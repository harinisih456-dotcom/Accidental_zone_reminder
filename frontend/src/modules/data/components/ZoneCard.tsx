import React from 'react';
import { AccidentZone } from '../types/zone';
import { ShieldAlert, MapPin, CheckCircle2, ExternalLink } from 'lucide-react';

interface ZoneCardProps {
  zone: AccidentZone;
}

function formatSourceLabel(source?: string | null, sourceUrl?: string | null): string {
  if (source === 'NHAI_AWARDED_BLACKSPOT_PDF_2025_2026') return 'NHAI Official PDF (2025–26)';
  if (source === 'NHAI_BALANCE_BLACKSPOT_PDF_2026') return 'NHAI Balance PDF (2026)';
  if (source === 'MORTH_ANDHRA_PRADESH_BLACK_SPOTS_PDF') return 'MoRTH AP PDF (2008–10)';
  if (source === 'MORTH_STATE_BLACK_SPOTS_PDF') return 'MoRTH Official State PDF';
  if (source === 'RAJYA_SABHA_UQ_2034_MORTH_2025') return 'Rajya Sabha UQ 2034';
  if (source && source.includes('MAHARASHTRA')) return 'MH Police .gov.in PDF';
  if (source && source.includes('PUNJAB')) return 'Punjab .gov.in PDF';
  const url = (sourceUrl || '').toLowerCase();
  if (url.includes('sansad.in')) return 'Rajya Sabha UQ 2034';
  if (url.includes('nhai.gov.in')) return 'NHAI Official PDF';
  if (url.includes('morth.gov.in')) return 'MoRTH Official PDF';
  if (url.includes('s3waas.gov.in') && url.includes('20250124')) return 'MH Police .gov.in PDF';
  if (url.includes('s3waas.gov.in') && url.includes('20191220')) return 'Punjab .gov.in PDF';
  if (url.includes('thehindu.com')) return 'The Hindu Report';
  if (url.includes('deccanchronicle.com')) return 'Deccan Chronicle';
  if (url.includes('indiatimes.com')) return 'Times of India';
  if (url.includes('thefederal.com')) return 'The Federal';
  if (url.includes('researchgate.net')) return 'Research Study';
  if (url.includes('adb.org')) return 'ADB Corridor Ref.';
  return 'Verified Report';
}

export const ZoneCard: React.FC<ZoneCardProps> = ({ zone }) => {
  const hasCoordinates = zone.latitude !== null && zone.longitude !== null;
  const hasAccidents = zone.accident_count !== null && zone.accident_count !== undefined;
  const hasFatalities = zone.fatalities !== null && zone.fatalities !== undefined;

  return (
    <div className="bg-white rounded-xl border border-border shadow-sm hover:shadow-md transition-shadow p-5 flex flex-col justify-between gap-4">
      <div>
        {/* Header Badges */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
              zone.source === 'NHAI_AWARDED_BLACKSPOT_PDF_2025_2026' ||
              zone.source === 'NHAI_BALANCE_BLACKSPOT_PDF_2026'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : zone.source === 'MORTH_ANDHRA_PRADESH_BLACK_SPOTS_PDF' ||
                    zone.source === 'MORTH_STATE_BLACK_SPOTS_PDF'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-danger-container text-on-danger-container border-red-200'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            {formatSourceLabel(zone.source, zone.source_url)}
          </span>

          {hasCoordinates && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-safe-container text-on-safe-container border border-emerald-200">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Mapped
            </span>
          )}
        </div>

        {/* Zone Name */}
        <h3 className="text-base font-bold text-on-surface tracking-tight mb-3">
          {zone.name}
        </h3>

        {/* Key Attributes Grid */}
        <div className="grid grid-cols-2 gap-y-2.5 gap-x-3 text-sm text-on-surface-secondary bg-surface-low p-3 rounded-lg border border-border">
          <div>
            <span className="text-[11px] font-semibold text-on-surface-muted block uppercase">Location</span>
            <span className="font-semibold text-on-surface">
              {zone.district}, {zone.state}
            </span>
          </div>

          <div>
            <span className="text-[11px] font-semibold text-on-surface-muted block uppercase">Highway</span>
            <span className="font-semibold text-on-surface">
              {zone.highway || zone.road_type || 'Highway'}
            </span>
          </div>

          {zone.black_spot_code && (
            <div>
              <span className="text-[11px] font-semibold text-on-surface-muted block uppercase">ID</span>
              <span className="font-mono text-xs font-semibold text-primary">
                {zone.black_spot_code}
              </span>
            </div>
          )}

          {zone.official_priority && (
            <div>
              <span className="text-[11px] font-semibold text-on-surface-muted block uppercase">Category</span>
              <span className="font-medium text-xs text-on-surface">
                {zone.official_priority}
              </span>
            </div>
          )}
        </div>

        {/* Show recorded counts ONLY when actually published in source */}
        {(hasAccidents || hasFatalities) && (
          <div className="grid grid-cols-2 gap-3 mt-3">
            {hasAccidents && (
              <div className="border border-border rounded-lg p-2.5 text-center bg-surface">
                <span className="text-xs font-medium text-on-surface-muted block">Accidents</span>
                <span className="text-lg font-bold text-on-surface tabular-nums">
                  {zone.accident_count}
                </span>
              </div>
            )}
            {hasFatalities && (
              <div className="border border-red-200 rounded-lg p-2.5 text-center bg-danger-container">
                <span className="text-xs font-medium text-danger block">Recorded Fatalities</span>
                <span className="text-lg font-bold text-on-danger-container tabular-nums">
                  {zone.fatalities}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Details: GPS Coordinates & Direct Source Link */}
      <div className="pt-3 border-t border-border text-xs text-on-surface-muted flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 font-mono tabular-nums">
          <MapPin className="w-3.5 h-3.5 text-danger" />
          <span>
            {hasCoordinates
              ? `${zone.latitude?.toFixed(5)}, ${zone.longitude?.toFixed(5)}`
              : 'District area'}
          </span>
        </div>

        {zone.source_url && (
          <a
            href={zone.source_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
          >
            Source
            <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>
    </div>
  );
};
