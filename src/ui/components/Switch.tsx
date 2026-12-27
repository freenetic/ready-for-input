import { useId } from 'preact/hooks';

export interface SwitchProps {
  checked: boolean;
  onChange: (nextChecked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  hideLabelText?: boolean;
  id?: string;
}

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  hideLabelText = false,
  id,
}: SwitchProps) {
  const autoId = useId();
  const switchId = id ?? autoId;
  const labelId = `${switchId}-label`;
  const descId = description ? `${switchId}-desc` : undefined;

  const button = (
    <button
      id={switchId}
      type="button"
      role="switch"
      class="jst-switch"
      aria-checked={checked}
      aria-labelledby={hideLabelText ? undefined : labelId}
      aria-label={hideLabelText ? label : undefined}
      aria-describedby={descId}
      disabled={disabled}
      onClick={() => {
        if (!disabled) {
          onChange(!checked);
        }
      }}
    >
      <span class="jst-switch-thumb" aria-hidden="true" />
    </button>
  );

  if (hideLabelText) {
    return button;
  }

  return (
    <div
      class={disabled ? 'jst-switch-row jst-switch-row--disabled' : 'jst-switch-row'}
    >
      <div class="jst-switch-copy">
        <span id={labelId} class="jst-switch-label">
          {label}
        </span>
        {description ? (
          <span id={descId} class="jst-switch-desc">
            {description}
          </span>
        ) : null}
      </div>
      {button}
    </div>
  );
}
