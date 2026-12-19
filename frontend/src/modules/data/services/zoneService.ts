/**
 * Accident Zone Data Service
 * 
 * ARCHITECTURE RULE:
 * This service communicates exclusively with the FastAPI backend (/api/zones).
 * Supabase is NEVER accessed directly from the client.
 */

import { apiUrl } from '../../../config/api';
import { AccidentZone, ZoneListResponse, ZoneQueryParams, ZoneStats } from '../types/zone';

export interface MorthSummaryResponse {
  records: AccidentZone[];
  total: number;
  source: string;
}

export interface APDistrictBlackSpot {
  district: string;
  state: string;
  highways: string;
  blackspots_count: number;
  short_term_completed: number;
  long_term_completed: number;
  latitude: number | null;
  longitude: number | null;
  source: string;
  source_url: string;
  source_date: string;
}

export interface APDistrictsResponse {
  districts: APDistrictBlackSpot[];
  total_districts: number;
  total_blackspots: number;
  total_short_term_completed: number;
  total_long_term_completed: number;
  kakinada_count: number;
  source: string;
  source_url: string;
  source_date: string;
}

export interface DemoZone {
  id: string;
  name: string;
  state: string;
  district: string;
  highway: string;
  latitude: number;
  longitude: number;
  severity: number;
  warning_radius: number;
  is_demo: boolean;
}

export interface DemoZoneListResponse {
  demo: boolean;
  source: string;
  count: number;
  zones: DemoZone[];
}

export interface HealthResponse {
  status: string;
  service: string;
  storage_mode: string;
  persistent: boolean;
  fallback_zone_count: number;
  fallback_accident_record_count: number;
}

export const zoneService = {
  /**
   * Checks live backend health and storage mode.
   */
  async fetchHealth(): Promise<HealthResponse> {
    const url = apiUrl('/api/health');
    const response = await fetch(url, {
      headers: {
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`Health check failed (${response.status})`);
    }

    return response.json();
  },

  /**
   * Retrieves active accident black-spot zones with optional filters.
   */
  async fetchZones(params: ZoneQueryParams = {}): Promise<ZoneListResponse> {
    const searchParams = new URLSearchParams();

    if (params.state) {
      searchParams.append('state', params.state);
    }
    if (params.district) {
      searchParams.append('district', params.district);
    }
    if (params.has_coordinates !== undefined) {
      searchParams.append('has_coordinates', String(params.has_coordinates));
    }
    if (params.limit !== undefined) {
      searchParams.append('limit', String(params.limit));
    }
    if (params.offset !== undefined) {
      searchParams.append('offset', String(params.offset));
    }

    const queryString = searchParams.toString();
    const url = apiUrl(`/api/zones${queryString ? `?${queryString}` : ''}`);

    const response = await fetch(url, {
      headers: {
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Failed to fetch zones (${response.status}): ${errorText}`);
    }

    return response.json();
  },

  /**
   * Retrieves all 26 Andhra Pradesh districts with official NH black-spot totals (RS UQ 2034, Aug 2025).
   */
  async fetchAPDistricts(): Promise<APDistrictsResponse> {
    const url = apiUrl('/api/zones/ap-districts');
    const response = await fetch(url, {
      headers: {
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Failed to fetch AP district black spots (${response.status}): ${errorText}`);
    }

    return response.json();
  },

  /**
   * Retrieves MoRTH 2024 macro state/city summary statistics (separate from GPS black spots).
   */
  async fetchMorthSummary(): Promise<MorthSummaryResponse> {
    const url = apiUrl('/api/zones/morth-2024-summary');
    const response = await fetch(url, {
      headers: {
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Failed to fetch MoRTH 2024 summary (${response.status}): ${errorText}`);
    }

    return response.json();
  },

  /**
   * Retrieves a single accident zone by its identifier.
   */
  async fetchZoneById(id: string): Promise<AccidentZone> {
    const url = apiUrl(`/api/zones/${encodeURIComponent(id)}`);
    const response = await fetch(url, {
      headers: {
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Failed to fetch zone details (${response.status}): ${errorText}`);
    }

    return response.json();
  },

  /**
   * Retrieves aggregated summary statistics for accident black spots.
   */
  async fetchZoneStats(): Promise<ZoneStats> {
    const url = apiUrl('/api/zones/stats');
    const response = await fetch(url, {
      headers: {
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Failed to fetch zone statistics (${response.status}): ${errorText}`);
    }

    return response.json();
  },
};
