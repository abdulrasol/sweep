import type { MessageKey } from './en';
import { review } from './ar/review';
import { modules } from './ar/modules';
import { shell } from './ar/shell';
import { misc } from './ar/misc';
import { files } from './ar/files';
import { diskMap } from './ar/map';
import { mac } from './ar/mac';

// The type makes a missing translation a compile error. Extra keys are the Arabic plural forms.
export const ar: Record<MessageKey, string> & Record<string, string> = {
  ...review, ...modules, ...shell, ...misc, ...files, ...diskMap, ...mac,
} as Record<MessageKey, string> & Record<string, string>;
