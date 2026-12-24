import { Box, CloseButton, Text } from "@mantine/core";
import type { CSSProperties, MouseEvent, ReactElement, Ref } from "react";

import { PART_STYLES } from "@/components/colored-part";
import { STATES } from "@/components/hint-state-badge";
import {
  getQueryParts,
  type FilterSubject,
  type QueryContext,
  type QueryPart,
} from "@/lib/hint-query";
import { playerColor } from "@/lib/player-colors";

const PADDING_START: number = 12;
const PADDING_END: number = 36;
/** How far a tag reaches past its text on each side, without moving it. */
const TAG_MARGIN: number = 2;
const CROSS_SIZE: number = 14;

/** Both layers need the same text layout, or the caret would drift. */
const TEXT_LAYOUT: CSSProperties = {
  fontFamily: "inherit",
  // See phone.css.
  fontSize: "var(--field-font-size, var(--mantine-font-size-sm))",
  fontKerning: "none",
  fontVariantLigatures: "none",
  letterSpacing: "normal",
  // Leaves some room between a tag and the word next to it.
  wordSpacing: 4,
};

/** For the input under the tags: its own text is hidden, but not its caret. */
export const TAGGED_INPUT_STYLE: CSSProperties = {
  ...TEXT_LAYOUT,
  paddingInlineStart: PADDING_START,
  paddingInlineEnd: PADDING_END,
  color: "transparent",
  caretColor: "var(--mantine-color-text)",
};

function subjectColor(about: FilterSubject): string {
  switch (about.type) {
    case "status":
      return `var(--mantine-color-${STATES[about.state].color}-text)`;
    case "kind":
      return PART_STYLES[about.kind].color;
    case "player":
      return playerColor(about);
    case "color":
      return about.color;
    case "other":
      return "var(--mantine-color-blue-text)";
  }
}

type QueryPartTextProps = {
  part: QueryPart;
  onRemove: (start: number) => void;
};

function QueryPartText({ part, onRemove }: QueryPartTextProps): ReactElement {
  if (part.type !== "filter") {
    if (part.type === "text") return <span aria-hidden>{part.text}</span>;
    const isMistake: boolean = part.type === "mistake";
    return (
      <Text
        span
        inherit
        aria-hidden
        c={isMistake ? "red" : "dimmed"}
        td={isMistake ? "underline wavy" : undefined}
      >
        {part.text}
      </Text>
    );
  }
  const color: string = subjectColor(part.about);
  const background: string = `color-mix(in srgb, ${color} 18%, transparent)`;
  return (
    <span
      data-tag
      style={{
        position: "relative",
        background,
        borderRadius: 4,
        padding: `3px ${String(TAG_MARGIN)}px`,
        // Cancels the padding, so the text stays where the input has it.
        marginInline: -TAG_MARGIN,
      }}
    >
      <span aria-hidden>
        {part.name}
        <span style={{ color }}>{part.value}</span>
      </span>
      <CloseButton
        // The query can be edited as text, so Tab does not stop at each cross.
        tabIndex={-1}
        aria-label={`Remove ${part.name}${part.value}`}
        title="Remove this filter"
        c="white"
        bg="gray.6"
        radius="xl"
        size={CROSS_SIZE}
        iconSize={10}
        // On the corner: inside the tag, it would push the text out of line
        // with the input.
        pos="absolute"
        top={-CROSS_SIZE / 3}
        right={-CROSS_SIZE / 2}
        style={{ pointerEvents: "auto", zIndex: 1 }}
        // Keeps the focus where it is.
        onMouseDown={(event: MouseEvent): void => event.preventDefault()}
        onClick={(): void => onRemove(part.start)}
      />
    </span>
  );
}

type QueryTagsProps = {
  ref: Ref<HTMLDivElement>;
  query: string;
  context: QueryContext;
  onRemove: (start: number) => void;
};

/** Draws the query over its input, with finished filters as tags. */
export function QueryTags({
  ref,
  query,
  context,
  onRemove,
}: QueryTagsProps): ReactElement {
  return (
    <Box
      pos="absolute"
      top={0}
      bottom={0}
      // The input's border takes one pixel on each side.
      left={PADDING_START + 1 - TAG_MARGIN}
      // Leaves room for the cross of a tag at the very end.
      right={PADDING_END + 1 - CROSS_SIZE / 2}
      pl={TAG_MARGIN}
      pr={CROSS_SIZE / 2}
      style={{
        ...TEXT_LAYOUT,
        display: "flex",
        alignItems: "center",
        overflow: "hidden",
        pointerEvents: "none",
        whiteSpace: "pre",
      }}
    >
      <div ref={ref}>
        {getQueryParts(query, context).map(
          (part: QueryPart, index: number): ReactElement => (
            <QueryPartText key={index} part={part} onRemove={onRemove} />
          ),
        )}
      </div>
    </Box>
  );
}
