import type { ReactNode, SVGProps } from 'react';

export interface SumiIconProps extends SVGProps<SVGSVGElement> {
  size?: number | undefined;
}

function SvgIcon({
  size = 16,
  children,
  ...props
}: SumiIconProps & { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {children}
    </svg>
  );
}

export function PenNibIcon(props: SumiIconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M11.5 2.5L13.5 4.5L5.5 12.5L2.5 13.5L3.5 10.5L11.5 2.5Z" />
      <path d="M9.75 4.25L11.75 6.25" />
    </SvgIcon>
  );
}

export function HighlighterIcon(props: SumiIconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M9.5 2.5L13.5 6.5L6.5 13.5H3.5L2.5 12.5V9.5L9.5 2.5Z" />
      <path d="M3 13.5H13.5" />
      <path d="M8 4L12 8" />
    </SvgIcon>
  );
}

export function EraserIcon(props: SumiIconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M6.5 3.5L12.5 9.5L8.5 13.5H4.5L2.5 11.5L6.5 3.5Z" />
      <path d="M4.5 7.5L10.5 13.5" />
      <path d="M7.5 13.5H13.5" />
    </SvgIcon>
  );
}

export function HandIcon(props: SumiIconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M5.5 8.5V3.5a1 1 0 0 1 2 0V7" />
      <path d="M7.5 7V2.5a1 1 0 0 1 2 0V7" />
      <path d="M9.5 7V3.5a1 1 0 0 1 2 0v4" />
      <path d="M11.5 6a1 1 0 0 1 2 0v3.5c0 2.6-1.8 4.5-4.5 4.5H8c-1.8 0-3.1-1-3.9-2.6L2.8 9.1a1 1 0 0 1 1.6-1.1l1.1 1" />
    </SvgIcon>
  );
}

export function DrawIcon(props: SumiIconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M2.5 11.5c2-4 4-4 5.5 0s3.5 4 5.5-5" />
      <circle cx="13.5" cy="4.5" r="1" fill="currentColor" stroke="none" />
    </SvgIcon>
  );
}

export function SearchIcon({ size = 15, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.5 10.5L14 14" />
    </SvgIcon>
  );
}

export function SidebarIcon({ size = 15, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <path d="M6 2.5V13.5" />
    </SvgIcon>
  );
}

export function BackArrowIcon({ size = 15, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <path d="M12.5 8H3.5" />
      <path d="M7.5 4L3.5 8L7.5 12" />
    </SvgIcon>
  );
}

export function ForwardArrowIcon({ size = 15, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <path d="M3.5 8H12.5" />
      <path d="M8.5 4L12.5 8L8.5 12" />
    </SvgIcon>
  );
}

export function ChevronDownIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <path d="M4 6L8 10L12 6" />
    </SvgIcon>
  );
}

export function ChevronRightIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <path d="M6 4L10 8L6 12" />
    </SvgIcon>
  );
}

export function StarIcon({
  size = 14,
  filled = false,
  ...props
}: SumiIconProps & { filled?: boolean }) {
  return (
    <SvgIcon size={size} fill={filled ? 'currentColor' : 'none'} {...props}>
      <path d="M8 2.2l1.8 3.6 4 .6-2.9 2.8.7 4-3.6-1.9-3.6 1.9.7-4-2.9-2.8 4-.6L8 2.2z" />
    </SvgIcon>
  );
}

export function SortIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <path d="M5 3.5V12.5M5 3.5L3 5.5M5 3.5L7 5.5" />
      <path d="M11 12.5V3.5M11 12.5L9 10.5M11 12.5L13 10.5" />
    </SvgIcon>
  );
}

export function PlusIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <path d="M8 3V13M3 8H13" />
    </SvgIcon>
  );
}

export function CopyIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 5.5V3.5a1.5 1.5 0 0 0-1.5-1.5H3.5A1.5 1.5 0 0 0 2 3.5V9a1.5 1.5 0 0 0 1.5 1.5h2" />
    </SvgIcon>
  );
}

export function CheckIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <path d="M3.2 8.2L6.5 11.5L12.8 4.5" />
    </SvgIcon>
  );
}

export function SettingsIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <circle cx="8" cy="8" r="2.2" />
      <path d="M8 2.2v1.3M8 12.5v1.3M2.2 8h1.3M12.5 8h1.3M3.9 3.9l.9.9M11.2 11.2l.9.9M12.1 3.9l-.9.9M4.8 11.2l-.9.9" />
    </SvgIcon>
  );
}

export function TrashIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <path d="M3 4.5h10M6 4.5V3h4v1.5M5 4.5l.6 8.5h4.8l.6-8.5" />
    </SvgIcon>
  );
}

export function CloseIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <path d="M4 4L12 12M12 4L4 12" />
    </SvgIcon>
  );
}

export function HistoryIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <path d="M3.2 7.5A5 5 0 1 1 4.5 11.5" />
      <path d="M2.5 4.5V7.8H5.8" />
      <path d="M8 5.2V8L10 9.2" />
    </SvgIcon>
  );
}

export function ExportIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <path d="M8 10V2.8M5 5.5L8 2.5L11 5.5" />
      <path d="M3 10.5V13h10v-2.5" />
    </SvgIcon>
  );
}

export function BookIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <path d="M3.5 2.5H12.5V13.5H3.5Z" />
      <path d="M6 2.5V13.5" />
    </SvgIcon>
  );
}

export function ExpandIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <path d="M6 2.5H2.5V6M10 2.5H13.5V6M6 13.5H2.5V10M10 13.5H13.5V10" />
    </SvgIcon>
  );
}

export function KeyIdeaIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <path d="M8 2.3a3.6 3.6 0 0 0-2.2 6.4c.4.3.7.8.7 1.3v.5h3V10c0-.5.3-1 .7-1.3A3.6 3.6 0 0 0 8 2.3Z" />
      <path d="M6.5 13h3" />
    </SvgIcon>
  );
}

export function ComplexityIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <path d="M2.5 12.5h11" />
      <path d="M3.5 11.5c3-.2 5.5-2.5 8.5-8" />
    </SvgIcon>
  );
}

export function EdgeCaseIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <path d="M8 2.5L13.5 12.5H2.5L8 2.5Z" />
      <path d="M8 6.5V9.2" />
      <circle cx="8" cy="11" r="0.5" fill="currentColor" stroke="none" />
    </SvgIcon>
  );
}

export function MistakeIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M5.8 5.8L10.2 10.2M10.2 5.8L5.8 10.2" />
    </SvgIcon>
  );
}

export function NoteIcon({ size = 14, ...props }: SumiIconProps) {
  return (
    <SvgIcon size={size} {...props}>
      <rect x="3" y="2.5" width="10" height="11" rx="1.5" />
      <path d="M5.5 6h5M5.5 8.5h5M5.5 11h3" />
    </SvgIcon>
  );
}

export function MinimizeWinIcon() {
  return (
    <svg
      aria-hidden="true"
      width="10"
      height="10"
      viewBox="0 0 10 10"
      stroke="currentColor"
      strokeWidth="1.2"
    >
      <path d="M0 5h10" />
    </svg>
  );
}

export function MaximizeWinIcon() {
  return (
    <svg
      aria-hidden="true"
      width="10"
      height="10"
      viewBox="0 0 10 10"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
    >
      <rect x="0.6" y="0.6" width="8.8" height="8.8" />
    </svg>
  );
}

export function CloseWinIcon() {
  return (
    <svg
      aria-hidden="true"
      width="10"
      height="10"
      viewBox="0 0 10 10"
      stroke="currentColor"
      strokeWidth="1.2"
    >
      <path d="M1 1l8 8M9 1L1 9" />
    </svg>
  );
}
