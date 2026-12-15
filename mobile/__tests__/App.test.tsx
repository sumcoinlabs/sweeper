/**
 * @format
 */
// Copyright (c) 2026 Sumtoshi. All rights reserved. This code is not to be distributed.

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import App from '../App';

test('renders correctly', async () => {
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<App />);
  });
});
