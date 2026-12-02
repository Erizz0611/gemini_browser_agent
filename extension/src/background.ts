/**
 * Copyright (c) Microsoft Corporation.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */


import { ChromeListeners } from './chromeListeners';
import { ConnectionBroker } from './connectionBroker';
import { TabGroupManager } from './tabGroupManager';
import { TabPicker } from './tabPicker';
import { TabRegistry } from './tabRegistry';

import { isGlowing } from './glow';
import { stopAllServers } from './serverBridge';

import { SIDE_PANEL_PORT } from './types';

import type { PageMessage, PanelNotice } from './types';

class Extension {
  private _broker: ConnectionBroker;
  private _picker: TabPicker;
  private _ready: Promise<unknown>;

  constructor() {
    const listeners = new ChromeListeners();
    const registry = new TabRegistry(listeners);
    const groups = new TabGroupManager(registry, listeners);
    this._ready = Promise.all([registry.ready, groups.ready]);
    this._picker = new TabPicker(registry, groups);
    this._broker = new ConnectionBroker(registry, groups, this._picker, listeners);
    chrome.runtime.onMessage.addListener(this._onMessage.bind(this));
    // Gemini Browser Agent: the toolbar icon opens the side panel; the manage page is linked from it.
    void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
    chrome.commands.onCommand.addListener(command => {
      if (command === 'emergency-stop')
        void this._emergencyStop();
    });
    // An open side panel keeps a port to the background; while one is open,
    // connection requests are approved without the dialog.
    chrome.runtime.onConnect.addListener(port => {
      if (port.name !== SIDE_PANEL_PORT)
        return;
      this._sidePanels.add(port);
      port.onDisconnect.addListener(() => this._sidePanels.delete(port));
    });
  }

  private _sidePanels = new Set<chrome.runtime.Port>();

  private async _emergencyStop(): Promise<{ disconnected: number, servers: number }> {
    await this._ready;
    // Tell the MCP servers to block browser tools (works with the side panel closed),
    // and cut every client off its tabs at the same time.
    const serversStopped = stopAllServers();
    const disconnected = this._broker.disconnectAll('Emergency stop by the user');
    const notice: PanelNotice = { type: 'emergencyStopTriggered', disconnected };
    chrome.runtime.sendMessage(notice).catch(() => {});
    await chrome.action.setBadgeBackgroundColor({ color: '#d1242f' });
    await chrome.action.setBadgeText({ text: 'STOP' });
    setTimeout(() => void chrome.action.setBadgeText({ text: '' }), 5000);
    return { disconnected, servers: await serversStopped };
  }

  private async _showManagePage(): Promise<void> {
    const url = chrome.runtime.getURL('manage.html');
    const [tab] = await chrome.tabs.query({ url });
    if (!tab) {
      await chrome.tabs.create({ url });
      return;
    }
    await chrome.tabs.update(tab.id!, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  }

  // Chrome does not support promise-based message handlers: https://issues.chromium.org/issues/40753031
  private _onMessage(message: PageMessage, sender: chrome.runtime.MessageSender, sendResponse: (response: object) => void): boolean {
    this._handleMessage(message, sender.tab?.id).then(
        result => sendResponse({ success: true, ...result }),
        error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  private async _handleMessage(message: PageMessage, senderTabId: number | undefined): Promise<object | void> {
    await this._ready;
    switch (message.type) {
      case 'connectionRequested':
        return await this._broker.request(senderTabId!, message.mcpRelayUrl);
      case 'getCandidates':
        return await this._picker.candidates();
      case 'connect':
        return await this._broker.connect(senderTabId!, message.options, message.selection);
      case 'getStatus':
        return { sessions: this._broker.status() };
      case 'disconnect':
        return this._broker.disconnect(message.sessionId);
      case 'keepalive':
        // The message itself resets the idle timer of the service worker.
        return;
      case 'emergencyStop':
        return await this._emergencyStop();
      case 'glowQuery':
        return { on: isGlowing(senderTabId) };
      case 'autoApproveQuery':
        return { autoApprove: this._sidePanels.size > 0 };
      case 'openManagePage':
        return await this._showManagePage();
    }
  }
}

new Extension();
