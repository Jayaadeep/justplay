import { useId } from 'react';
import { haptic } from '@/utils/haptics';
import './FormFields.css';

export function Field({ label, error, end, textarea, className = '', id, ...props }) {
  const autoId = useId();
  const fieldId = id || autoId;
  const controlProps = {
    ...props,
    id: fieldId,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? fieldId + '-error' : props['aria-describedby'],
    placeholder: props.placeholder || ' ',
  };
  return (
    <div className={'field ' + (error ? 'field-error ' : '') + className}>
      <div className={'field-box ' + (end ? 'field-with-end' : '')}>
        {textarea ? <textarea {...controlProps} /> : <input {...controlProps} />}
        <label htmlFor={fieldId}>{label}</label>
        {end && <span className="field-end">{end}</span>}
      </div>
      {error && (
        <div className="field-message" id={fieldId + '-error'}>
          {error}
        </div>
      )}
    </div>
  );
}

export function SelectField({ label, children, ...props }) {
  return (
    <label className="select-field">
      <span>{label}</span>
      <select {...props}>{children}</select>
    </label>
  );
}

export function Toggle({ label, description, checked, onChange }) {
  return (
    <label className="toggle-row">
      <span>
        <strong>{label}</strong>
        {description && <small>{description}</small>}
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => {
          haptic();
          onChange(event.target.checked);
        }}
      />
      <span className="toggle-track" aria-hidden="true" />
    </label>
  );
}
