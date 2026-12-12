import type { SVGProps } from 'react';
import type { PowerType } from '@shared/game/superpowers';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 16, children, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export function IconLock(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4" y="11" width="16" height="10" rx="2.5" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </Svg>
  );
}

export function IconUnlock(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4" y="11" width="16" height="10" rx="2.5" />
      <path d="M8 11V7a4 4 0 0 1 7.4-2" />
    </Svg>
  );
}

export function IconLink(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M10 13a5 5 0 0 0 7.07 0l2.83-2.83a5 5 0 0 0-7.07-7.07L11.2 4.7" />
      <path d="M14 11a5 5 0 0 0-7.07 0L4.1 13.83a5 5 0 0 0 7.07 7.07l1.62-1.62" />
    </Svg>
  );
}

export function IconCheck(props: IconProps) {
  return (
    <Svg {...props}>
      <polyline points="20 6 9 17 4 12" />
    </Svg>
  );
}

export function IconClose(props: IconProps) {
  return (
    <Svg {...props}>
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </Svg>
  );
}

export function IconArrowLeft(props: IconProps) {
  return (
    <Svg {...props}>
      <line x1="19" y1="12" x2="5" y2="12" />
      <polyline points="12 19 5 12 12 5" />
    </Svg>
  );
}

export function IconPlay({ size = 16, ...rest }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...rest}>
      <path d="M7 5.2v13.6c0 .8.87 1.3 1.56.88l11.1-6.8a1.03 1.03 0 0 0 0-1.76L8.56 4.32A1.02 1.02 0 0 0 7 5.2z" />
    </svg>
  );
}

export function IconPause({ size = 16, ...rest }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...rest}>
      <rect x="5" y="4" width="5" height="16" rx="1.5" />
      <rect x="14" y="4" width="5" height="16" rx="1.5" />
    </svg>
  );
}

export function IconVolumeOn(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M11 5 6 9H2v6h4l5 4V5z" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </Svg>
  );
}

export function IconVolumeOff(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M11 5 6 9H2v6h4l5 4V5z" />
      <line x1="22" y1="9" x2="16" y2="15" />
      <line x1="16" y1="9" x2="22" y2="15" />
    </Svg>
  );
}

export function IconRefresh(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" />
      <polyline points="21 3 21 8 16 8" />
    </Svg>
  );
}

export function IconGlobe(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9.5" />
      <line x1="2.5" y1="12" x2="21.5" y2="12" />
      <path d="M12 2.5a14.5 14.5 0 0 1 0 19 14.5 14.5 0 0 1 0-19" />
    </Svg>
  );
}

export function IconUsers(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </Svg>
  );
}

export function IconEye(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z" />
      <circle cx="12" cy="12" r="3" />
    </Svg>
  );
}

export function IconCrown(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m3 18 2-11 5 4 2-6 2 6 5-4 2 11H3z" />
    </Svg>
  );
}

export function IconBot(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4" y="7" width="16" height="12" rx="3" />
      <line x1="12" y1="3" x2="12" y2="7" />
      <circle cx="9" cy="13" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="15" cy="13" r="1.2" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function IconCamera(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="6" width="18" height="13" rx="2.5" />
      <circle cx="12" cy="12.5" r="3.2" />
      <path d="M8.5 6 10 4h4l1.5 2" />
    </Svg>
  );
}

export function IconBall(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9.5" />
      <polygon points="12 7.5 16 10.4 14.5 15 9.5 15 8 10.4" />
      <line x1="12" y1="2.5" x2="12" y2="7.5" />
      <line x1="21" y1="9.3" x2="16" y2="10.4" />
      <line x1="17.6" y1="19.7" x2="14.5" y2="15" />
      <line x1="6.4" y1="19.7" x2="9.5" y2="15" />
      <line x1="3" y1="9.3" x2="8" y2="10.4" />
    </Svg>
  );
}

export function IconPlus(props: IconProps) {
  return (
    <Svg {...props}>
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </Svg>
  );
}

export function IconChat(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </Svg>
  );
}

export function IconSliders(props: IconProps) {
  return (
    <Svg {...props}>
      <line x1="4" y1="6" x2="20" y2="6" />
      <line x1="4" y1="12" x2="20" y2="12" />
      <line x1="4" y1="18" x2="20" y2="18" />
      <circle cx="9" cy="6" r="2" fill="#0b0f17" />
      <circle cx="15" cy="12" r="2" fill="#0b0f17" />
      <circle cx="10" cy="18" r="2" fill="#0b0f17" />
    </Svg>
  );
}

export function IconBolt(props: IconProps) {
  return (
    <Svg {...props}>
      <polygon points="13 2 4 14 12 14 11 22 20 10 12 10 13 2" fill="currentColor" stroke="none" />
    </Svg>
  );
}

/** Minimalist geometric SVG icons for the 6 superpowers (matches Canvas glyphs 1:1). */
export function PowerSvgIcon({ power, size = 18, ...rest }: IconProps & { power: PowerType }) {
  switch (power) {
    case 'dash':
      return (
        <Svg size={size} {...rest}>
          <polyline points="6 6 12 12 6 18" />
          <polyline points="12.5 6 18.5 12 12.5 18" />
        </Svg>
      );
    case 'overcharge':
      return (
        <Svg size={size} {...rest}>
          <polygon points="13.2 3 6.5 12.5 12 12.5 10.8 21 17.5 11.5 12 11.5 13.2 3" fill="currentColor" stroke="none" />
        </Svg>
      );
    case 'freeze':
      return (
        <Svg size={size} {...rest}>
          <polygon points="12 3.5 19.4 7.75 19.4 16.25 12 20.5 4.6 16.25 4.6 7.75" />
          <circle cx="12" cy="12" r="2.3" fill="currentColor" stroke="none" />
        </Svg>
      );
    case 'phase':
      return (
        <Svg size={size} {...rest}>
          <circle cx="12" cy="12" r="7.5" strokeDasharray="3.8 3.2" />
          <circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none" />
        </Svg>
      );
    case 'curve':
      return (
        <Svg size={size} {...rest}>
          <path d="M5.5 16.5 A 7.5 7.5 0 1 1 17.5 8.5" />
          <polyline points="14 6.5 18 8.7 16.2 12.6" />
        </Svg>
      );
    case 'turbo':
      return (
        <Svg size={size} {...rest}>
          <line x1="4" y1="8" x2="14" y2="8" />
          <line x1="3" y1="12" x2="19" y2="12" />
          <line x1="5" y1="16" x2="14" y2="16" />
          <polyline points="15 8.5 19.5 12 15 15.5" />
        </Svg>
      );
  }
}
