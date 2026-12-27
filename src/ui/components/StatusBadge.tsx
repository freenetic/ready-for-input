import type { FocusStatusCode } from '../../shared/messages';

export type StatusTone = 'success' | 'warning' | 'neutral';

export function getStatusTone(code: FocusStatusCode): StatusTone {
  if (code === 'focused') {
    return 'success';
  }
  if (code === 'paused_global' || code === 'paused_site') {
    return 'warning';
  }
  return 'neutral';
}

export interface StatusBadgeProps {
  code: FocusStatusCode;
  message: string;
}

export function StatusBadge({ code, message }: StatusBadgeProps) {
  const tone = getStatusTone(code);

  return (
    <div
      class={`rfi-status-badge rfi-status-badge--${tone}`}
      role="status"
      aria-live="polite"
    >
      <span class="rfi-status-badge__dot" aria-hidden="true" />
      <span class="rfi-status-badge__text">{message}</span>
    </div>
  );
}
