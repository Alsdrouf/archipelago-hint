import { Group, Paper, Stack, Text, Title } from "@mantine/core";
import type { ReactElement, ReactNode } from "react";

type SectionProps = {
  title: string;
  text: string;
  /** Buttons next to the title. */
  actions?: ReactNode;
  children?: ReactNode;
};

/** One part of the account page. */
export function Section({
  title,
  text,
  actions,
  children,
}: SectionProps): ReactElement {
  return (
    <Paper withBorder p="lg" component="section" aria-label={title}>
      <Stack>
        <Group justify="space-between" align="flex-start">
          <Stack gap={4} flex="1 1 260px">
            <Title order={2} size="h4">
              {title}
            </Title>
            <Text size="sm" c="dimmed">
              {text}
            </Text>
          </Stack>
          {actions !== undefined && <Group gap="xs">{actions}</Group>}
        </Group>
        {children}
      </Stack>
    </Paper>
  );
}
