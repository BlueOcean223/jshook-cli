import type { CoreTool } from '@core/tools/types';
import { objectTool } from './support';

export const fridaTools: CoreTool[] = [
  objectTool(
    'tls_cert_pin_bypass_frida',
    'Bypass certificate pinning via Frida injection (supports BoringSSL, Chrome, OkHttp).',
  ),
];
