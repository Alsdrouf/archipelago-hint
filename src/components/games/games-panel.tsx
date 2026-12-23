"use client";

import type { Apworld, Rom } from "@api/contract";
import { Stack, VisuallyHidden } from "@mantine/core";
import type { ReactElement } from "react";

import { AddedGames } from "@/components/games/added-games";
import { Roms } from "@/components/games/roms";
import { useSite } from "@/lib/site-store";
import { useApi, type ApiData } from "@/lib/use-api";

/** Each change of one list can change the other. */
function AdminLists(): ReactElement {
  const apworlds: ApiData<Apworld[]> = useApi<Apworld[]>("/apworlds");
  const roms: ApiData<Rom[]> = useApi<Rom[]>("/roms");
  const { refresh } = useSite();
  function reload(): void {
    apworlds.reload();
    roms.reload();
    // How many wait is next to the link to this page.
    void refresh();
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
  const { isAdmin } = useSite();
  return (
    <Stack>
      <VisuallyHidden component="h1">Games</VisuallyHidden>
      {isAdmin ? <AdminLists /> : <PlayerList />}
    </Stack>
  );
}
