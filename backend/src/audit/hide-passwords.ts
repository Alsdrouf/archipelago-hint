/** Console commands can set passwords, which must not end up in the log. */
export const hidePasswords = (command: string): string =>
  command.replace(/(password\S*|!admin\s+login)\s+\S.*$/is, "$1 (hidden)");
