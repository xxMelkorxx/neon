import React from 'react';
import { BookOpen, CheckSquare, Plug, Sliders, Sparkles } from 'lucide-react';

import { useAppStore } from '../../application/useAppStore';
import { RightPanelTab } from '../../domain/enums';

/**
 * PyCharm-style vertical icon rail on the right edge toggling Rules, MCP, Skills,
 * Session Settings/Handoff, and External Tasks panels.
 *
 * @returns Rendered right tool rail.
 */
export const RightToolRail: React.FC = () => {
  const rightPanelTab = useAppStore((s) => s.rightPanelTab);
  const setRightPanelTab = useAppStore((s) => s.setRightPanelTab);

  const items: Array<{ tab: RightPanelTab; title: string; icon: React.ReactNode }> = [
    { tab: RightPanelTab.Rules, title: 'Rules & Memory', icon: <BookOpen size={15} strokeWidth={1.7} /> },
    { tab: RightPanelTab.Mcp, title: 'MCP Servers', icon: <Plug size={15} strokeWidth={1.7} /> },
    { tab: RightPanelTab.Skills, title: 'Skills & Plugins', icon: <Sparkles size={15} strokeWidth={1.7} /> },
    { tab: RightPanelTab.Settings, title: 'Session Settings & Handoff', icon: <Sliders size={15} strokeWidth={1.7} /> },
    { tab: RightPanelTab.Tasks, title: 'Tasks (Jira / Linear)', icon: <CheckSquare size={15} strokeWidth={1.7} /> },
  ];

  return (
    <aside className="tool-rail right-rail" data-component="RightToolRail">
      {items.map((item) => (
        <button
          key={item.tab}
          type="button"
          className={`rail-btn ${rightPanelTab === item.tab ? 'active' : ''}`}
          title={item.title}
          onClick={() => setRightPanelTab(item.tab)}
        >
          {item.icon}
        </button>
      ))}
    </aside>
  );
};
