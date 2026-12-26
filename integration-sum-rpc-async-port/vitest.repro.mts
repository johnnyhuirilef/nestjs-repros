import { mergeConfig } from 'vitest/config';
import base from './vitest.config.integration.mts';

export default mergeConfig(base, {
  test: { setupFiles: [process.env.REPRO_SETUP as string] },
});
