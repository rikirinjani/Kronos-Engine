import type { Sector, SectorState, WorldContext, TickHandler, RNG } from "./types.js";
import { draw } from "./draw.js";
import { CLIMATE_EVENTS, ECONOMY_EVENTS, GEOPOLITICS_EVENTS, publishTyped } from "./events.js";

export type ExtremeWeatherType = "heatwave" | "flood" | "drought" | "hurricane" | "wildfire";

export interface ExtremeWeatherEvent {
  type: ExtremeWeatherType;
  region: string;
  severity: number;
  year: number;
  description: string;
}

export interface ClimateState extends SectorState {
  _sectorId: "climate";
  year: number;
  tickCount: number;
  co2Concentration: number;
  annualEmissions: number;
  annualEmissionsNoise: number;
  temperatureAnomaly: number;
  extremeEvents: ExtremeWeatherEvent[];
  seaLevelRise: number;
}

const PRE_INDUSTRIAL_CO2 = 280;
const CLIMATE_SENSITIVITY = 3;
const AIRBORNE_FRACTION = 0.45;
const ATMOSPHERIC_MASS = 7.8;

/**
 * Gt CO2 per year added for each USD of GDP growth: 37 Gt over the 5.83e13 USD
 * start economy of RP-CONTEMP-002, so emissions grow in step with GDP.
 */
export const EMISSIONS_GT_PER_USD = 6.3e-13;

/**
 * The factor used before the unit fix. It added USD to a Gt field and pushed CO2
 * to millions of ppm. Only for reproducing experiments that were run with it.
 * See docs/experiments/CLIMATE-EMISSION-UNIT-FIX-2026-12-24.md.
 */
export const LEGACY_EMISSIONS_PER_USD = 0.00005;

export interface ClimateSectorOptions {
  /** Kept out of ClimateState on purpose: a new state field would add a metric to every run diff. */
  emissionsGtPerUsd?: number;
}

function emissionsToConcentration(emissionsGt: number): number {
  return (emissionsGt * AIRBORNE_FRACTION) / ATMOSPHERIC_MASS;
}

function calcTemperatureAnomaly(co2: number): number {
  if (co2 <= PRE_INDUSTRIAL_CO2) return 0;
  return CLIMATE_SENSITIVITY * Math.log2(co2 / PRE_INDUSTRIAL_CO2);
}

const EVENT_TYPES: ExtremeWeatherType[] = ["heatwave", "flood", "drought", "hurricane", "wildfire"];

function pickWeatherType(rng: RNG): ExtremeWeatherType {
  return EVENT_TYPES[Math.floor(draw(rng, "global", "storm-type") * EVENT_TYPES.length)]!;
}

function extractRegion(nationId: string): string {
  if (nationId === "IDN" || nationId === "SGP" || nationId === "MYS" || nationId === "PHL" || nationId === "THA" || nationId === "VNM") return "southeast-asia";
  if (nationId === "USA" || nationId === "CAN") return "north-america";
  if (nationId === "GBR" || nationId === "FRA" || nationId === "DEU") return "western-europe";
  if (nationId === "RUS") return "eastern-europe";
  if (nationId === "CHN" || nationId === "JPN" || nationId === "KOR") return "east-asia";
  if (nationId === "IND" || nationId === "PAK") return "south-asia";
  if (nationId === "AUS" || nationId === "NZL") return "oceania";
  if (nationId === "BRA" || nationId === "ARG") return "south-america";
  if (nationId === "ZAF" || nationId === "NGA") return "africa";
  if (nationId === "SAU" || nationId === "IRN") return "middle-east";
  return "global";
}

export function createClimateSector(options: ClimateSectorOptions = {}): Sector {
  const emissionsGtPerUsd = options.emissionsGtPerUsd ?? EMISSIONS_GT_PER_USD;
  const events = [CLIMATE_EVENTS.TEMP_SHIFT, CLIMATE_EVENTS.EXTREME_WEATHER, CLIMATE_EVENTS.EMISSIONS_CHANGE];

  const handlers: TickHandler[] = [
    {
      eventType: ECONOMY_EVENTS.GDP_SHIFT,
      handle(event, state) {
        const s = state as ClimateState;
        const gdpDelta = event.data.gdpDelta as number;
        const emissionsDelta = gdpDelta * emissionsGtPerUsd;
        return {
          ...s,
          annualEmissions: Math.max(0, s.annualEmissions + emissionsDelta),
        };
      },
    },
    {
      eventType: GEOPOLITICS_EVENTS.WAR_START,
      handle(event, state) {
        const s = state as ClimateState;
        const warEmissions = 2.5;
        return {
          ...s,
          annualEmissions: s.annualEmissions + warEmissions,
        };
      },
    },
  ];

  return {
    id: "climate",
    name: "Climate",
    cadence: 1,
    events,

    init(seed: number, config: Record<string, unknown>): ClimateState {
      const co2Concentration = (config.co2Concentration as number) ?? 420;
      const annualEmissions = (config.annualEmissions as number) ?? 37;
      const year = (config.year as number) ?? 2026;
      const annualEmissionsNoise = (config.annualEmissionsNoise as number) ?? 0.2;

      return {
        _sectorId: "climate",
        year,
        tickCount: 0,
        annualEmissionsNoise,
        co2Concentration,
        annualEmissions,
        temperatureAnomaly: calcTemperatureAnomaly(co2Concentration),
        extremeEvents: [],
        seaLevelRise: 0,
      };
    },

    tick(state: SectorState, world: WorldContext): ClimateState {
      const s = state as ClimateState;
      const { rng, eventBus, tick } = world;
      const oldTemp = s.temperatureAnomaly;
      const oldEmissions = s.annualEmissions;

      s.year += 1;
      s.tickCount += 1;
      s.co2Concentration += emissionsToConcentration(s.annualEmissions);
      s.annualEmissions = Math.max(0, s.annualEmissions + (draw(rng, "global", "emissions") - 0.5) * s.annualEmissionsNoise);
      s.temperatureAnomaly = calcTemperatureAnomaly(s.co2Concentration);
      s.seaLevelRise += 0.5 + draw(rng, "global", "sea-level") * 3.5;

      if (Math.abs(s.temperatureAnomaly - oldTemp) >= 0.01) {
        publishTyped(eventBus, {
          type: CLIMATE_EVENTS.TEMP_SHIFT,
          source: "climate",
          data: { oldAnomaly: oldTemp, newAnomaly: s.temperatureAnomaly, co2Concentration: s.co2Concentration },
          tick,
        });
      }

      if (Math.abs(s.annualEmissions - oldEmissions) >= 1) {
        publishTyped(eventBus, {
          type: CLIMATE_EVENTS.EMISSIONS_CHANGE,
          source: "climate",
          data: { oldEmissions, newEmissions: s.annualEmissions },
          tick,
        });
      }

      const baseEventChance = 0.1 + (s.temperatureAnomaly - 1.2) * 0.05;
      const eventChance = Math.max(0.05, Math.min(0.5, baseEventChance));
      const newEvents: ExtremeWeatherEvent[] = [];

      if (draw(rng, "global", "storm") < eventChance) {
        const weatherType = pickWeatherType(rng);
        const severity = Math.round((1 + draw(rng, "global", "storm-severity") * 4 + s.temperatureAnomaly * 0.5) * 10) / 10;
        const region = extractRegion("global");

        newEvents.push({
          type: weatherType,
          region,
          severity,
          year: s.year,
          description: `${weatherType} (severity ${severity}) in ${region} at year ${s.year}`,
        });

        publishTyped(eventBus, {
          type: CLIMATE_EVENTS.EXTREME_WEATHER,
          source: "climate",
          data: { weatherType, region, severity, year: s.year, description: `${weatherType} (severity ${severity}) in ${region} at year ${s.year}` },
          tick,
        });
      }

      s.extremeEvents = [...s.extremeEvents, ...newEvents];
      return s;
    },

    handlers,
  };
}
