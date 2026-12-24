import { YAML_MAX } from "@api/contract";

import { ShownError } from "@/lib/api";

const FILE_NAME = /\.(ya?ml|txt)$/i;

/** The settings in the file that someone chose or dropped. */
export async function readYamlFile([
  file,
  ...others
]: readonly File[]): Promise<string> {
  if (!file) throw new ShownError("There is no file.");
  if (others.length > 0) throw new ShownError("Add one file at a time.");
  if (!FILE_NAME.test(file.name)) {
    throw new ShownError(`${file.name} isn't a YAML file.`);
  }
  // Characters take up to four bytes.
  if (file.size > YAML_MAX * 4) throw new ShownError("This file is too large.");
  // Archipelago starts its own files with an invisible mark.
  return (await file.text()).replace(/^\uFEFF/, "");
}
