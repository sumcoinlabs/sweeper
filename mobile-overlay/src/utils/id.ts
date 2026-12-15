// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.
export function createAnonymousId(): string {
  return `anon_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}
