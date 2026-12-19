import React from 'react';
import {
  ArrowUp,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  MapPin,
  RotateCcw,
  RotateCw,
  ArrowUpLeft,
  ArrowUpRight,
  GitMerge,
} from 'lucide-react';

interface GoogleMapsDirectionIconProps {
  maneuverType?: string;
  modifier?: string;
  className?: string;
}

export const GoogleMapsDirectionIcon: React.FC<GoogleMapsDirectionIconProps> = ({
  maneuverType = 'continue',
  modifier = 'straight',
  className = 'w-5 h-5',
}) => {
  const t = maneuverType.toLowerCase();
  const m = modifier.toLowerCase();

  if (t === 'arrive') return <Flag className={className} />;
  if (t === 'depart') return <MapPin className={className} />;
  if (t === 'roundabout' || t === 'rotary') return <RotateCw className={className} />;
  if (t === 'merge') return <GitMerge className={className} />;

  if (m.includes('uturn')) return <RotateCcw className={className} />;
  if (m.includes('slight left')) return <ArrowUpLeft className={className} />;
  if (m.includes('slight right')) return <ArrowUpRight className={className} />;
  if (m.includes('left')) return <CornerUpLeft className={className} />;
  if (m.includes('right')) return <CornerUpRight className={className} />;

  return <ArrowUp className={className} />;
};
