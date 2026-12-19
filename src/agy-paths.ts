import * as os from 'os';
import * as path from 'path';

/** Home folder; tests set ANTIGRAVITY_HARNESS_HOME to a fixture folder. */
export const home = (): string => process.env.ANTIGRAVITY_HARNESS_HOME || os.homedir();
export const geminiDir = (): string => path.join(home(), '.gemini');
/** Global rules, skills, mcp_config.json, config.json. */
export const agyConfigDir = (): string => path.join(geminiDir(), 'config');
/** brain/, builtin/, conversations/. */
export const agyHomeDir = (): string => path.join(geminiDir(), 'antigravity');
export const agyBuiltinDir = (): string => path.join(agyHomeDir(), 'builtin');
export const agyCliSettingsFile = (): string => path.join(geminiDir(), 'antigravity-cli', 'settings.json');
