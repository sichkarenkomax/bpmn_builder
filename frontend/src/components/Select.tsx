import {
  Children,
  isValidElement,
  type ChangeEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';

import { SelectMenu, type SelectMenuOption } from './SelectMenu';

interface OptionProps {
  value?: string | number;
  disabled?: boolean;
  children?: ReactNode;
}

type SelectProps = Omit<
  SelectHTMLAttributes<HTMLSelectElement>,
  'onChange' | 'multiple' | 'size'
> & {
  children: ReactNode;
  onChange?: (event: ChangeEvent<HTMLSelectElement>) => void;
};

function readOptions(children: ReactNode): SelectMenuOption[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement<OptionProps>(child)) {
      return [];
    }
    const value = child.props.value;
    // Текст опции может быть строкой или массивом вида [2, '×'].
    const label = Children.toArray(child.props.children)
      .filter(
        (part): part is string | number => typeof part === 'string' || typeof part === 'number',
      )
      .join('');
    return [
      {
        value: value === undefined ? label : String(value),
        label,
        ...(child.props.disabled ? { disabled: true } : {}),
      },
    ];
  });
}

/**
 * Оформленный список как у сортировки, но с прежним API: внутри остаётся
 * нативный `<select>` (скрытый), поэтому существующие onChange и тесты
 * продолжают работать. Видимый слой — `SelectMenu`.
 */
export function Select({
  children,
  onChange,
  value,
  className,
  disabled,
  'aria-label': ariaLabel,
  ...rest
}: SelectProps) {
  const options = readOptions(children);
  const current = value === undefined ? '' : String(value);

  return (
    <span className={className ? `ui-select ${className}` : 'ui-select'}>
      <SelectMenu
        ariaLabel={ariaLabel ?? ''}
        value={current}
        options={options}
        disabled={disabled}
        onChange={(next) => {
          const event = {
            target: { value: next },
            currentTarget: { value: next },
          } as ChangeEvent<HTMLSelectElement>;
          onChange?.(event);
        }}
      />
      <select
        {...rest}
        className="ui-select__native"
        value={value}
        disabled={disabled}
        tabIndex={-1}
        aria-hidden="true"
        onChange={onChange}
      >
        {children}
      </select>
    </span>
  );
}
