"use client";

import {
  ROLES,
  type ManagedUser,
  type Role,
  type UsersResponse,
} from "@api/contract";
import {
  ActionIcon,
  Alert,
  Badge,
  Group,
  Loader,
  Menu,
  Pagination,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import {
  useEffect,
  useState,
  type ChangeEvent,
  type ReactElement,
} from "react";

import {
  UserActionModal,
  type UserAction,
} from "@/components/admin/user-action-modal";
import { useAccount } from "@/lib/account-store";
import { callApi, errorMessage } from "@/lib/api";

const SEARCH_DELAY_MS = 300;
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
  const [search, setSearch] = useState<string>("");
  const [debouncedSearch] = useDebouncedValue(search.trim(), SEARCH_DELAY_MS);
  const [page, setPage] = useState<number>(1);
  /** Goes up to load the list again. */
  const [version, setVersion] = useState<number>(0);
  const [found, setFound] = useState<UsersResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<UserAction | null>(null);

  useEffect((): (() => void) => {
    const controller: AbortController = new AbortController();
    const query: string = new URLSearchParams({
      search: debouncedSearch,
      page: String(page),
    }).toString();
    callApi("GET", `/users?${query}`, { signal: controller.signal }).then(
      (answer: unknown): void => {
        const next = answer as UsersResponse;
        setFound(next);
        setError(null);
        // The last user of the last page may have been deleted.
        const lastPage: number = Math.ceil(next.total / next.pageSize);
        if (page > 1 && page > lastPage) setPage(Math.max(1, lastPage));
      },
      (failure: unknown): void => {
        if (!controller.signal.aborted) setError(errorMessage(failure));
      },
    );
    return (): void => controller.abort();
  }, [debouncedSearch, page, version]);

  const pages: number = found ? Math.ceil(found.total / found.pageSize) : 0;
  return (
    <Stack>
      <TextInput
        aria-label="Search users"
        placeholder="Search by username"
        value={search}
        onChange={(event: ChangeEvent<HTMLInputElement>): void => {
          setSearch(event.currentTarget.value);
          setPage(1);
        }}
      />
      {error !== null && (
        <Alert color="red" title="Couldn't load the users">
          {error}
        </Alert>
      )}
      {found === null && error === null && (
        <Loader size="sm" aria-label="Loading users" />
      )}
      {found?.total === 0 && (
        <Text size="sm" c="dimmed" py="xl" ta="center">
          No users match this search.
        </Text>
      )}
      {found !== null && found.total > 0 && (
        <Table.ScrollContainer minWidth={520}>
          <Table verticalSpacing="xs">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Username</Table.Th>
                <Table.Th>Role</Table.Th>
                <Table.Th>Joined</Table.Th>
                <Table.Th aria-label="Actions" />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {found.users.map((user: ManagedUser): ReactElement => (
                <UserRow
                  key={user.id}
                  user={user}
                  isSelf={user.id === selfId}
                  onAction={setAction}
                />
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}
      {found !== null && (
        <Group justify="space-between">
          <Text size="sm" c="dimmed">
            {found.total} {found.total === 1 ? "user" : "users"}
          </Text>
          {pages > 1 && (
            <Pagination
              size="sm"
              total={pages}
              value={page}
              onChange={setPage}
            />
          )}
        </Group>
      )}
      {action !== null && (
        <UserActionModal
          action={action}
          onClose={(): void => setAction(null)}
          onDone={(): void =>
            setVersion((current: number): number => current + 1)
          }
        />
      )}
    </Stack>
  );
}

/** Every account of this website, for admins. */
export function UsersPanel(): ReactElement {
  const { status, account } = useAccount();
  return (
    <Stack>
      <Title order={1} size="h2">
        Users
      </Title>
      {status === "loading" ? (
        <Loader size="sm" aria-label="Loading your account" />
      ) : status === "off" ? (
        <Alert color="yellow" title="Accounts aren't available">
          This website runs without accounts, or can&apos;t reach them now.
        </Alert>
      ) : account?.role !== "admin" ? (
        <Alert color="yellow" title="Only for admins">
          {account === null
            ? "Sign in with an admin account to see this page."
            : "Your account isn't allowed to see this page."}
        </Alert>
      ) : (
        <Paper withBorder p="lg">
          <UsersTable selfId={account.id} />
        </Paper>
      )}
    </Stack>
  );
}
