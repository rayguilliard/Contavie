import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { Credentials } from "google-auth-library";
import type { Account } from "../shared/types.ts";
import { seal, unseal } from "./security.ts";
export interface StoredAccount extends Account {
  tokens: Credentials;
}
export class Vault {
  private file: string;
  accounts: StoredAccount[];
  constructor(
    dir: string,
    private key: Buffer,
    private memory = false,
  ) {
    this.file = join(dir, "accounts.enc");
    if (memory) {
      this.accounts = [];
      return;
    }
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    this.accounts = existsSync(this.file)
      ? unseal<StoredAccount[]>(readFileSync(this.file, "utf8"), key)
      : [];
  }
  save() {
    if (this.memory) return;
    const temporary = `${this.file}.tmp`;
    writeFileSync(temporary, seal(this.accounts, this.key), { mode: 0o600 });
    chmodSync(temporary, 0o600);
    renameSync(temporary, this.file);
  }
  publicAccounts(): Account[] {
    return this.accounts.map(({ tokens: _tokens, ...account }) => account);
  }
  get(id: string) {
    return this.accounts.find((a) => a.id === id);
  }
}
