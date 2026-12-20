interface IconProps {
  size?: number;
  className?: string;
}

const base = (size: number, className?: string) => ({
  viewBox: '0 0 16 16',
  width: size,
  height: size,
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className,
  'aria-hidden': true as const,
});

export function IconPlus({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M8 2.5v11M2.5 8h11" /></svg>;
}
export function IconSearch({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></svg>;
}
export function IconSidebar({ size = 14, className }: IconProps) {
  return <svg {...base(size, className)}><rect x="2" y="2.5" width="12" height="11" rx="1.8" /><path d="M6 2.5v11" /></svg>;
}
export function IconPlay({ size = 12, className }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} fill="currentColor" className={className} aria-hidden="true">
      <path d="M4 2.6v10.8a.6.6 0 0 0 .9.52l8.9-5.4a.6.6 0 0 0 0-1.04L4.9 2.08a.6.6 0 0 0-.9.52Z" />
    </svg>
  );
}
export function IconBuild({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M9.5 2.5 13.5 6.5 11.5 8.5 7.5 4.5zM8.5 5.5 2.5 11.5 4.5 13.5 10.5 7.5" /></svg>;
}
export function IconEye({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M1.8 8s2.4-4.2 6.2-4.2S14.2 8 14.2 8s-2.4 4.2-6.2 4.2S1.8 8 1.8 8Z" /><circle cx="8" cy="8" r="1.8" /></svg>;
}
export function IconEyeOff({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M2.2 2.2 13.8 13.8M6.5 4A6.2 6.2 0 0 1 8 3.8C11.8 3.8 14.2 8 14.2 8a9.8 9.8 0 0 1-2.1 2.6M9.7 11.9A6 6 0 0 1 8 12.2C4.2 12.2 1.8 8 1.8 8a9.6 9.6 0 0 1 2.6-3.1" /></svg>;
}
export function IconSort({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M2.5 4h7M2.5 8h5M2.5 12h3M11.5 3.5v9M9.5 10.5l2 2 2-2" /></svg>;
}
export function IconLayout({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><rect x="2" y="2.5" width="4" height="4" rx="1" /><rect x="10" y="2.5" width="4" height="4" rx="1" /><rect x="6" y="9.5" width="4" height="4" rx="1" /><path d="M6 4.5h4M8 4.5v5" /></svg>;
}
export function IconSettings({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><circle cx="8" cy="8" r="2.2" /><path d="M8 2v1.6M8 12.4V14M2 8h1.6M12.4 8H14M3.7 3.7l1.1 1.1M11.2 11.2l1.1 1.1M12.3 3.7l-1.1 1.1M4.8 11.2l-1.1 1.1" /></svg>;
}
export function IconFit({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M2.2 5.2V3.2a1 1 0 0 1 1-1h2M10.8 2.2h2a1 1 0 0 1 1 1v2M13.8 10.8v2a1 1 0 0 1-1 1h-2M5.2 13.8h-2a1 1 0 0 1-1-1v-2" /></svg>;
}
export function IconRefresh({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M13 8a5 5 0 1 1-1.5-3.6M11.8 2v2.5H9.3" /></svg>;
}
export function IconSave({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M8 2v7.2M5.2 6.6 8 9.4l2.8-2.8M2.5 11.4v1.1a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1.1" /></svg>;
}
export function IconBack({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M10 3 5 8l5 5" /></svg>;
}
export function IconForward({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="m6 3 5 5-5 5" /></svg>;
}
export function IconClose({ size = 12, className }: IconProps) {
  return <svg {...base(size, className)}><path d="m3.5 3.5 9 9M12.5 3.5l-9 9" /></svg>;
}
export function IconChevronDown({ size = 11, className }: IconProps) {
  return <svg {...base(size, className)}><path d="m4 6 4 4 4-4" /></svg>;
}
export function IconCopy({ size = 12, className }: IconProps) {
  return <svg {...base(size, className)}><rect x="5.5" y="5.5" width="8" height="8" rx="1.4" /><path d="M10.5 5.5V3.9A1.4 1.4 0 0 0 9.1 2.5H3.9A1.4 1.4 0 0 0 2.5 3.9v5.2a1.4 1.4 0 0 0 1.4 1.4h1.6" /></svg>;
}
export function IconTrash({ size = 12, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M2.5 4.2h11M6 4.2V2.8h4v1.4M4 4.2l.7 9.3h6.6l.7-9.3" /></svg>;
}
export function IconFolderMove({ size = 12, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M2 4a1.2 1.2 0 0 1 1.2-1.2h3l1.3 1.4h5.3A1.2 1.2 0 0 1 14 5.4v6.6a1.2 1.2 0 0 1-1.2 1.2H3.2A1.2 1.2 0 0 1 2 12V4Z" /><path d="M6.5 8.8h4M9 7l1.8 1.8L9 10.6" /></svg>;
}
export function IconFocus({ size = 12, className }: IconProps) {
  return <svg {...base(size, className)}><circle cx="8" cy="8" r="3" /><path d="M8 1.8v2.2M8 12v2.2M1.8 8H4M12 8h2.2" /></svg>;
}
export function IconEdit({ size = 12, className }: IconProps) {
  return <svg {...base(size, className)}><path d="m10.8 2.4 2.8 2.8-8.2 8.2H2.6v-2.8z" /></svg>;
}
export function IconFlag({ size = 12, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M3.2 2v12M3.2 2.8h8.2l-1.8 2.8 1.8 2.8H3.2" /></svg>;
}
export function IconLayers({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M8 2.2 14 5.5 8 8.8 2 5.5zM2 8.8 8 12.1l6-3.3M2 11.4l6 3.1 6-3.1" /></svg>;
}
export function IconAlignLeft({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M2.5 2v12M5 4h8v3H5zM5 9h5v3H5z" /></svg>;
}
export function IconAlignCenter({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M8 2v12M4 4h8v3H4zM5.5 9h5v3h-5z" /></svg>;
}
export function IconAlignRight({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M13.5 2v12M3 4h8v3H3zM6 9h5v3H6z" /></svg>;
}
export function IconAlignTop({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M2 2.5h12M4 5h3v8H4zM9 5h3v5H9z" /></svg>;
}
export function IconAlignMiddle({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M2 8h12M4 4h3v8H4zM9 5.5h3v5H9z" /></svg>;
}
export function IconAlignBottom({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M2 13.5h12M4 3h3v8H4zM9 6h3v5H9z" /></svg>;
}
export function IconDistributeH({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M2.5 2v12M13.5 2v12M6.5 5h3v6h-3z" /></svg>;
}
export function IconDistributeV({ size = 13, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M2 2.5h12M2 13.5h12M5 6.5h6v3H5z" /></svg>;
}
export function IconWatch({ size = 12, className }: IconProps) {
  return <svg {...base(size, className)}><circle cx="8" cy="8" r="5" /><path d="M8 5v3.2l2 1.2" /></svg>;
}
export function IconOpenExt({ size = 12, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M9.5 2.5h4v4M13.5 2.5 7 9M12.5 9.2v3.3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1h3.3" /></svg>;
}
export function IconWarn({ size = 12, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M8 2.2 14 13H2zM8 6.2v3.2M8 11.2v.1" /></svg>;
}
export function IconLink({ size = 12, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M6.4 9.6 9.6 6.4M5 7.4 3.4 9a2.1 2.1 0 0 0 3 3L8 10.4M8 5.6 9.6 4a2.1 2.1 0 0 1 3 3L11 8.6" /></svg>;
}
export function IconCheck({ size = 12, className }: IconProps) {
  return <svg {...base(size, className)}><path d="m3 8.2 3.2 3.2L13 4.6" /></svg>;
}
