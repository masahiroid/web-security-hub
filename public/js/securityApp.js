'use strict';
import { wireZapConnection } from './security/zapConnection.js';
import { wireDynamicScan } from './security/dynamicScan.js';
import { wireStaticScan } from './security/staticScan.js';
import { wireIpaScan } from './security/ipaScan.js';
import { wireClaudeCodeReview } from './security/claudeCodeReview.js';
wireZapConnection(); wireDynamicScan(); wireStaticScan(); wireIpaScan(); wireClaudeCodeReview();
