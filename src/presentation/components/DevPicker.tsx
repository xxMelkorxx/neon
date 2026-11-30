import React, { useEffect } from 'react';

import { useAppStore } from '../../application/useAppStore';

/**
 * Development-only overlay allowing one-click copying of component metadata for AI agents.
 *
 * @returns Null render (attaches global click listener when enabled).
 */
export const DevPicker: React.FC = () => {
  const pickerActive = useAppStore((s) => s.pickerActive);
  const togglePicker = useAppStore((s) => s.togglePicker);
  const showToast = useAppStore((s) => s.showToast);

  useEffect(() => {
    if (!pickerActive) return;

    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const comp = target?.closest<HTMLElement>('[data-component]');
      if (!comp) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = comp.getBoundingClientRect();
      const info = `<${comp.dataset.component} width=${Math.round(rect.width)}px height=${Math.round(rect.height)}px />`;
      if (navigator.clipboard) {
        void navigator.clipboard.writeText(info);
      }
      showToast(`Copied: ${info}`);
      togglePicker();
    };

    document.addEventListener('click', handleClick, true);
    return () => document.removeEventListener('click', handleClick, true);
  }, [pickerActive, togglePicker, showToast]);

  return null;
};
