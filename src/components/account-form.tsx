"use client";

import { Alert, Button, PasswordInput, Stack, TextInput } from "@mantine/core";
import { useForm, type UseFormReturnType } from "@mantine/form";
import { useState, type ReactElement, type ReactNode } from "react";

import { errorMessage } from "@/lib/api";

/** One text box. Its name is also its key in the values. */
export type AccountField<Name extends string> = {
  name: Name;
  label: string;
  description?: string;
  /** What password managers put in it. */
  autoComplete:
    "username" | "current-password" | "new-password" | "one-time-code" | "off";
  /** Says what is wrong with a value, or null. */
  validate: (value: string, values: Record<Name, string>) => string | null;
};

type AccountFormProps<Name extends string> = {
  fields: readonly AccountField<Name>[];
  submitLabel: string;
  /** Throws when it fails. The message is then shown. */
  onSubmit: (values: Record<Name, string>) => Promise<void>;
  /** Between the boxes and the button. */
  extra?: ReactNode;
  /** Below the button. */
  children?: ReactNode;
};

/** The shared part of everything that asks for a name, password or code. */
export function AccountForm<Name extends string>({
  fields,
  submitLabel,
  onSubmit,
  extra,
  children,
}: AccountFormProps<Name>): ReactElement {
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState<boolean>(false);
  const form: UseFormReturnType<Record<string, string>> = useForm<
    Record<string, string>
  >({
    initialValues: Object.fromEntries(
      fields.map(({ name }: AccountField<Name>): [string, string] => [
        name,
        "",
      ]),
    ),
    validate: Object.fromEntries(
      fields.map(({ name, validate }: AccountField<Name>) => [
        name,
        (value: string, values: Record<string, string>): string | null =>
          validate(value, values),
      ]),
    ),
  });

  async function submit(values: Record<string, string>): Promise<void> {
    if (sending) return;
    setError(null);
    setSending(true);
    try {
      await onSubmit(values);
    } catch (failure: unknown) {
      setError(errorMessage(failure));
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={form.onSubmit(
        (values: Record<string, string>): void => void submit(values),
      )}
    >
      <Stack>
        {fields.map(
          (
            { name, label, description, autoComplete }: AccountField<Name>,
            index: number,
          ): ReactElement => {
            const Input: typeof TextInput | typeof PasswordInput =
              autoComplete.endsWith("password") ? PasswordInput : TextInput;
            return (
              <Input
                key={name}
                {...form.getInputProps(name)}
                name={name}
                label={label}
                description={description}
                autoComplete={autoComplete}
                autoCapitalize="none"
                {...(autoComplete === "one-time-code" && {
                  inputMode: "numeric",
                })}
                spellCheck={false}
                disabled={sending}
                data-autofocus={index === 0 || undefined}
                // For a form that follows another one in the same window.
                autoFocus={index === 0}
              />
            );
          },
        )}
        {extra}
        {error !== null && <Alert color="red">{error}</Alert>}
        <Button type="submit" loading={sending}>
          {submitLabel}
        </Button>
        {children}
      </Stack>
    </form>
  );
}
