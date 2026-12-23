"use client";

import {
  ROLES,
  type Account,
  type ManagedUser,
  type Role,
  type UsersResponse,
} from "@api/contract";
import {
  ActionIcon,
  Badge,
  Group,
  Menu,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { useState, type ReactElement } from "react";

import { AccountGate } from "@/components/account-gate";
import { SearchedTable } from "@/components/admin/searched-table";
import {
  UserActionModal,
  type UserAction,
} from "@/components/admin/user-action-modal";
import { Breadcrumb } from "@/components/breadcrumb";

const DATE: Intl.DateTimeFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
});

function UserRow({
  user,
  isSelf,
  onAction,
}: {
  user: ManagedUser;
  isSelf: boolean;
  onAction: (action: UserAction) => void;
}): ReactElement {
  return (
    <Table.Tr>
      <Table.Td>
        <Group gap="xs">
          {user.username}
          {isSelf && (
            <Text span size="sm" c="dimmed">
              (you)
            </Text>
          )}
          {user.blocked && <Badge color="red">Blocked</Badge>}
        </Group>
      </Table.Td>
      <Table.Td>
        <Select<Role>
          aria-label={`Role of ${user.username}`}
          size="xs"
          w={130}
          data={ROLES}
          value={user.role}
          allowDeselect={false}
          disabled={isSelf}
          onChange={(role: Role | null): void => {
            if (role !== null && role !== user.role) {
              onAction({ kind: "role", user, role });
            }
          }}
        />
      </Table.Td>
      <Table.Td>{DATE.format(new Date(user.createdAt))}</Table.Td>
      <Table.Td ta="right">
        {!isSelf && (
          <Menu position="bottom-end">
            <Menu.Target>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={`Actions for ${user.username}`}
              >
                ⋯
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item
                onClick={(): void => onAction({ kind: "reset", user })}
              >
                Reset password
              </Menu.Item>
              {user.hasTwoFactor && (
                <Menu.Item
                  onClick={(): void => onAction({ kind: "two-factor", user })}
                >
                  Turn off two-step sign-in
                </Menu.Item>
              )}
              <Menu.Item
                onClick={(): void =>
                  onAction({ kind: user.blocked ? "unblock" : "block", user })
                }
              >
                {user.blocked ? "Unblock" : "Block"}
              </Menu.Item>
              <Menu.Item
                color="red"
                onClick={(): void => onAction({ kind: "delete", user })}
              >
                Delete
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        )}
      </Table.Td>
    </Table.Tr>
  );
}

function UsersTable({ selfId }: { selfId: string }): ReactElement {
  const [action, setAction] = useState<UserAction | null>(null);
  return (
    <SearchedTable<UsersResponse>
      path="/users"
      nouns={["user", "users"]}
      placeholder="Search by username"
      minWidth={520}
      head={
        <Table.Tr>
          <Table.Th>Username</Table.Th>
          <Table.Th>Role</Table.Th>
          <Table.Th>Joined</Table.Th>
          <Table.Th aria-label="Actions" />
        </Table.Tr>
      }
      modal={(reload: () => void): ReactElement | null =>
        action && (
          <UserActionModal
            action={action}
            onClose={(): void => setAction(null)}
            onDone={reload}
          />
        )
      }
    >
      {({ users }: UsersResponse): ReactElement[] =>
        users.map((user: ManagedUser): ReactElement => (
          <UserRow
            key={user.id}
            user={user}
            isSelf={user.id === selfId}
            onAction={setAction}
          />
        ))
      }
    </SearchedTable>
  );
}

/** Every account of this website, for admins. */
export function UsersPanel(): ReactElement {
  return (
    <Stack>
      <Breadcrumb current="Users" />
      <Title order={1} size="h2">
        Users
      </Title>
      <AccountGate adminOnly>
        {({ id }: Account): ReactElement => (
          <Paper withBorder p="lg">
            <UsersTable selfId={id} />
          </Paper>
        )}
      </AccountGate>
    </Stack>
  );
}
