import { templateDb } from './template.ts';
await (await templateDb()).close();
