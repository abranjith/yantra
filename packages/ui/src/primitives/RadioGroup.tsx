import type { ReactNode } from 'react';
import {
  Radio as AriaRadio,
  RadioGroup as AriaRadioGroup,
  type RadioGroupProps as AriaRadioGroupProps,
  type RadioProps as AriaRadioProps,
} from 'react-aria-components';

import { cn, tv } from '../lib/cn.js';

import { FieldDescription, FieldErrorText, FieldLabel, type FieldChromeProps } from './field.js';

export const radioOuterStyles = tv({
  base: 'flex size-5 shrink-0 items-center justify-center rounded-full border border-field-edge bg-sunken group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-accent group-focus-visible:outline-solid group-invalid:border-signal-failed',
  variants: {
    selected: {
      true: 'border-accent bg-accent',
    },
    disabled: {
      true: 'border-rule bg-sunken text-ink-3',
    },
  },
});

export interface RadioGroupProps
  extends Omit<AriaRadioGroupProps, 'className' | 'style' | 'children'>, FieldChromeProps {
  readonly children: ReactNode;
  readonly className?: string;
}

/**
 * A radio group with Drshya field chrome and no implicit default selection
 * unless the caller explicitly provides `value` or `defaultValue`.
 */
export function RadioGroup({
  label,
  description,
  labelSize,
  errorMessage,
  children,
  className,
  ...props
}: RadioGroupProps): ReactNode {
  return (
    <AriaRadioGroup {...props} className={cn('flex flex-col gap-2', className)}>
      <FieldLabel size={labelSize} isRequired={props.isRequired === true}>
        {label}
      </FieldLabel>
      <div className="flex flex-col gap-2">{children}</div>
      {description === undefined ? null : (
        <FieldDescription size={labelSize}>{description}</FieldDescription>
      )}
      <FieldErrorText>{errorMessage}</FieldErrorText>
    </AriaRadioGroup>
  );
}

export interface RadioProps extends Omit<AriaRadioProps, 'className' | 'style' | 'children'> {
  readonly children: ReactNode;
  readonly description?: string;
  readonly className?: string;
}

/** One radio option inside {@link RadioGroup}. */
export function Radio({ children, description, className, ...props }: RadioProps): ReactNode {
  return (
    <AriaRadio
      {...props}
      className={cn(
        'group flex cursor-default items-start gap-2.5 text-ink disabled:text-ink-3',
        className,
      )}
    >
      {({ isSelected, isDisabled }) => (
        <>
          <span
            aria-hidden="true"
            data-focus-indicator
            className={radioOuterStyles({
              selected: isSelected && !isDisabled,
              disabled: isDisabled,
              className: 'mt-0.5',
            })}
          >
            {isSelected ? <span className="size-2 rounded-full bg-on-accent" /> : null}
          </span>
          <span className="flex flex-col gap-0.5">
            <span className="text-caption leading-5">{children}</span>
            {description === undefined ? null : (
              <span className="text-micro text-ink-2">{description}</span>
            )}
          </span>
        </>
      )}
    </AriaRadio>
  );
}

/**
 * A segment. Selected is the surface tone with an Ion ring and Ion text: Study
 * 02 draws an Ion tint, but small Ion text on that tint falls below 4.5:1 in
 * the light theme, and `accent-ink` is specified for the surface tone.
 */
export const segmentStyles = tv({
  base: 'group cursor-default rounded-chip text-ink-2 outline-none hover:text-ink selected:bg-surface selected:text-accent-ink selected:ring-1 selected:ring-accent selected:ring-inset disabled:text-ink-3',
  variants: {
    voice: {
      // The expanded uppercase voice of the Mission mode switch.
      label: 'type-label',
      body: 'text-caption font-semibold',
    },
  },
  defaultVariants: { voice: 'body' },
});

/** One segment of a {@link SegmentedControl}. */
export interface SegmentedOption {
  readonly id: string;
  readonly label: ReactNode;
  readonly isDisabled?: boolean;
}

export interface SegmentedControlProps extends Omit<
  AriaRadioGroupProps,
  'className' | 'style' | 'children' | 'value' | 'onChange' | 'orientation'
> {
  readonly options: readonly SegmentedOption[];
  readonly value: string | null;
  readonly onChange: (value: string) => void;
  /** `label`: expanded uppercase (mode words); `body`: plain words and numbers. */
  readonly voice?: 'label' | 'body';
  readonly className?: string;
}

/**
 * A segmented control: one choice from a few, drawn as joined segments. It is
 * a radio group (arrow keys move and select, the group announces its choice);
 * the selected segment shows an Ion ring and tint, never color alone, since
 * `aria-checked` and the ring both mark it.
 */
export function SegmentedControl({
  options,
  value,
  onChange,
  voice = 'body',
  className,
  ...props
}: SegmentedControlProps): ReactNode {
  return (
    <AriaRadioGroup
      {...props}
      orientation="horizontal"
      value={value}
      onChange={onChange}
      className={cn(
        'inline-flex max-w-full flex-wrap gap-0.5 rounded-control border border-rule bg-sunken p-0.75',
        className,
      )}
    >
      {options.map((option) => (
        <AriaRadio
          key={option.id}
          value={option.id}
          {...(option.isDisabled === true ? { isDisabled: true } : {})}
          className={segmentStyles({ voice })}
        >
          {/* The keyboard focus ring: a segment focuses a hidden native input,
              so the ring is drawn here, as Radio draws it on its circle. */}
          <span
            data-focus-indicator
            className="block rounded-chip px-3 py-1.5 group-focus-visible:outline-2 group-focus-visible:outline-offset-1 group-focus-visible:outline-accent group-focus-visible:outline-solid"
          >
            {option.label}
          </span>
        </AriaRadio>
      ))}
    </AriaRadioGroup>
  );
}
