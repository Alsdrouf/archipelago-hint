"use client";

import type { Account, Apworld, Rom } from "@api/contract";
import { Stack, Title } from "@mantine/core";
import type { ReactElement } from "react";

import { AccountGate } from "@/components/account-gate";
import { Breadcrumb } from "@/components/breadcrumb";
import { AddedGames } from "@/components/games/added-games";
import { Roms } from "@/components/games/roms";
import { useApi, type ApiData } from "@/lib/use-api";

/** Each change of one list can change the other. */
function AdminLists(): ReactElement {
  const apworlds: ApiData<Apworld[]> = useApi<Apworld[]>("/apworlds");
  const roms: ApiData<Rom[]> = useApi<Rom[]>("/roms");
  function reload(): void {
    apworlds.reload();
    roms.reload();
  }
  return (
    <Stack>
      <AddedGames isAdmin list={{ ...apworlds, reload }} />
      <Roms list={{ ...roms, reload }} />
    </Stack>
  );
}

function PlayerList(): ReactElement {
  const apworlds: ApiData<Apworld[]> = useApi<Apworld[]>("/apworlds");
  return <AddedGames isAdmin={false} list={apworlds} />;
}

/** What was added to the games of Archipelago itself. */
export function GamesPanel(): ReactElement {
  return (
    <Stack>
      <Breadcrumb current="Games" />
      <Title order={1} size="h2">
        Games
      </Title>
      <AccountGate>
        {({ role }: Account): ReactElement =>
          role === "admin" ? <AdminLists /> : <PlayerList />
        }
      </AccountGate>
    </Stack>
  );
}
