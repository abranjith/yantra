import type { ReactNode } from 'react';
import {
  Input,
  TextArea,
  TextField as AriaTextField,
  type TextFieldProps as AriaTextFieldProps,
} from 'react-aria-components';

import { cn } from '../lib/cn.js';

import {
  FieldDescription,
  FieldErrorText,
  FieldLabel,
  fieldInputStyles,
  type FieldChromeProps,
} from './field.js';

export interface TextFieldProps
  extends Omit<AriaTextFieldProps, 'className' | 'style' | 'children'>, FieldChromeProps {
  readonly multiline?: boolean;
  /** `engine` sets the value in the mono voice, for IDs and URLs. */
  readonly voice?: 'body' | 'engine';
  readonly placeholder?: string;
  /** Rows of a multiline field. */
  readonly rows?: number;
  /** Keeps the label for assistive technology only (the context already names the field). */
  readonly labelHidden?: boolean;
  /**
   * `field` (default): a bordered control. `bare`: borderless, lead-sized
   * text for a field that sits inside a larger surface which draws the edge
   * and the focus ring (the Mission goal bar).
   */
  readonly appearance?: 'field' | 'bare';
  readonly className?: string;
}

/** A bare field: the surrounding surface draws the edge and the focus ring. */
const BARE_INPUT =
  'w-full resize-none border-0 bg-transparent px-5 pt-4.5 pb-1.5 text-lead text-ink outline-none placeholder:text-ink-3 disabled:text-ink-3';

/** A single- or multi-line text field with the shared field anatomy. */
export function TextField({
  label,
  description,
  labelSize,
  errorMessage,
  multiline = false,
  voice = 'body',
  placeholder,
  rows,
  labelHidden = false,
  appearance = 'field',
  className,
  ...props
}: TextFieldProps): ReactNode {
  const input =
    appearance === 'bare'
      ? cn(BARE_INPUT, voice === 'engine' ? 'type-engine' : 'font-sans')
      : fieldInputStyles({ voice, className: multiline ? 'min-h-24 py-2' : 'h-10' });
  const placeholderProp = placeholder === undefined ? {} : { placeholder };
  return (
    <AriaTextField
      {...props}
      className={cn('flex flex-col', appearance === 'bare' ? 'gap-0' : 'gap-1.5', className)}
    >
      <FieldLabel
        size={labelSize}
        isRequired={props.isRequired === true}
        {...(labelHidden ? { className: 'sr-only' } : {})}
      >
        {label}
      </FieldLabel>
      {multiline ? (
        <TextArea
          {...placeholderProp}
          {...(rows === undefined ? {} : { rows })}
          className={input}
        />
      ) : (
        <Input {...placeholderProp} className={input} />
      )}
      {description === undefined ? null : (
        <FieldDescription size={labelSize}>{description}</FieldDescription>
      )}
      <FieldErrorText>{errorMessage}</FieldErrorText>
    </AriaTextField>
  );
}
