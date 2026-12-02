import { Controller, type Control, type FieldValues, type Path } from 'react-hook-form';
import type { TextInputProps } from 'react-native';
import { Field, Select, type Option } from './ui';

/** react-hook-form bindings for the UI kit. */
export function FText<T extends FieldValues>({ control, name, label, ...p }: { control: Control<T>; name: Path<T>; label: string } & TextInputProps) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Field label={label} value={field.value ?? ''} onChangeText={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} {...p} />
      )}
    />
  );
}

export function FMoney<T extends FieldValues>(p: { control: Control<T>; name: Path<T>; label: string; placeholder?: string }) {
  return <FText {...p} keyboardType="decimal-pad" placeholder={p.placeholder ?? '0.00'} />;
}

export function FNumber<T extends FieldValues>(p: { control: Control<T>; name: Path<T>; label: string; placeholder?: string }) {
  return <FText {...p} keyboardType="number-pad" />;
}

export function FSelect<T extends FieldValues>({ control, name, label, options }: { control: Control<T>; name: Path<T>; label: string; options: Option[] }) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => <Select label={label} value={field.value} options={options} onChange={field.onChange} error={fieldState.error?.message} />}
    />
  );
}
