/**
 * 菜单栏。菜单结构在此集中声明，行为通过 onCommand 回调交给应用层处理，
 * UI 模块不直接修改游戏状态。
 */
import { el } from './dom.js';

export const MENU_DEFINITION = [
  {
    id: 'game',
    label: '游戏',
    items: [
      { id: 'game.new', label: '新游戏', shortcut: 'F2' },
      { id: 'game.pause', label: '暂停', shortcut: 'P' },
      { id: 'game.hint', label: '提示', shortcut: 'H' },
      { id: 'game.retry', label: '原局重玩', shortcut: 'Ctrl+R' },
      { id: 'game.replay', label: '查看回放…' },
      { type: 'separator' },
      { id: 'game.noGuess', label: '无猜模式', check: true },
      { id: 'difficulty.beginner', label: '初级', group: 'difficulty' },
      { id: 'difficulty.intermediate', label: '中级', group: 'difficulty' },
      { id: 'difficulty.expert', label: '高级', group: 'difficulty' },
      { id: 'difficulty.custom', label: '自定义…', group: 'difficulty' },
      { id: 'game.favorites', label: '收藏难度…' },
      { type: 'separator' },
      { id: 'records', label: '最佳成绩…' },
      { type: 'separator' },
      { id: 'exit', label: '退出' },
    ],
  },
  {
    id: 'settings',
    label: '设置',
    items: [
      { id: 'setting.sound', label: '音效', check: true },
      { id: 'setting.reducedMotion', label: '减少动画', check: true },
      { id: 'setting.allowQuestion', label: '允许问号标记', check: true },
      { type: 'separator' },
      { id: 'setting.scale.1', label: '显示缩放：100%', group: 'scale' },
      { id: 'setting.scale.1.25', label: '显示缩放：125%', group: 'scale' },
      { id: 'setting.scale.1.5', label: '显示缩放：150%', group: 'scale' },
      { type: 'separator' },
      { id: 'setting.resetRecords', label: '清除成绩与统计…' },
    ],
  },
  {
    id: 'help',
    label: '帮助',
    items: [
      { id: 'help.rules', label: '游戏规则' },
      { id: 'help.controls', label: '操作说明' },
      { id: 'help.achievements', label: '成就列表…' },
      { id: 'help.records', label: '最佳成绩…' },
      { type: 'separator' },
      { id: 'help.about', label: '关于本项目' },
    ],
  },
];

function isSeparator(item) {
  return item.type === 'separator';
}

export function createMenuBar({ container, onCommand, definition = MENU_DEFINITION }) {
  const entries = new Map(); // itemId -> HTMLElement
  const menus = new Map(); // menuId -> { button, popup, menu }
  const groups = new Map();
  const doc = container.ownerDocument;
  const view = doc.defaultView;
  let openId = null;

  // 下拉菜单按可见视口定位，不让窄窗口或放大的棋盘把菜单项挤出屏幕。
  function placePopup() {
    if (!openId) return;
    const { popup, button } = menus.get(openId);
    const anchor = button.getBoundingClientRect();
    const width = doc.documentElement.clientWidth || view.innerWidth;
    const height = doc.documentElement.clientHeight || view.innerHeight;
    const below = Math.max(0, height - anchor.bottom - 3);
    const above = Math.max(0, anchor.top - 3);
    const flip = below < popup.scrollHeight && above > below;
    popup.style.maxHeight = Math.floor(flip ? above : below) + 'px';
    const box = popup.getBoundingClientRect();
    popup.style.left = Math.max(2, Math.min(anchor.left, width - box.width - 2)) + 'px';
    popup.style.top = (flip ? Math.max(2, anchor.top - box.height - 1) : anchor.bottom + 1) + 'px';
  }

  function handleScroll(event) {
    if (openId && !menus.get(openId).popup.contains(event.target)) placePopup();
  }

  function closeMenu({ focusButton = false } = {}) {
    if (!openId) return;
    const current = menus.get(openId);
    if (current) {
      current.popup.hidden = true;
      current.menu.classList.remove('is-open');
      current.button.setAttribute('aria-expanded', 'false');
      if (focusButton) current.button.focus();
    }
    openId = null;
  }

  function openMenu(menuId, { focusFirst = false, focusLast = false } = {}) {
    const target = menus.get(menuId);
    if (!target) return;
    if (openId !== menuId) {
      closeMenu();
      target.popup.hidden = false;
      target.popup.scrollTop = 0;
      target.menu.classList.add('is-open');
      target.button.setAttribute('aria-expanded', 'true');
      openId = menuId;
      placePopup();
    }
    if (focusFirst || focusLast) {
      const items = target.popup.querySelectorAll('[role^="menuitem"]:not([disabled])');
      (focusLast ? items[items.length - 1] : items[0])?.focus();
    }
  }

  function moveTop(direction, fromId = openId) {
    const ids = [...menus.keys()];
    const index = (ids.indexOf(fromId) + direction + ids.length) % ids.length;
    if (openId) openMenu(ids[index], { focusFirst: true });
    else menus.get(ids[index]).button.focus();
  }

  function moveWithinPopup(popup, direction) {
    const items = [...popup.querySelectorAll('[role^="menuitem"]:not([disabled])')];
    if (items.length === 0) return;
    const current = doc.activeElement;
    const index = items.indexOf(current);
    const next = index === -1 ? 0 : (index + direction + items.length) % items.length;
    items[next].focus();
  }

  function dispatch(itemId) {
    closeMenu({ focusButton: true });
    onCommand(itemId);
  }

  for (const menuDef of definition) {
    const menu = el('div.menu', { dataset: { menu: menuDef.id } });
    const popupId = `menu-popup-${menuDef.id}`;
    const button = el(
      'button.menu__button',
      {
        type: 'button',
        role: 'menuitem',
        'aria-haspopup': 'true',
        'aria-expanded': 'false',
        'aria-controls': popupId,
        text: menuDef.label,
        on: {
          click: (event) => {
            event.stopPropagation();
            if (openId === menuDef.id) closeMenu();
            else openMenu(menuDef.id);
          },
          mouseenter: () => {
            if (openId && openId !== menuDef.id) openMenu(menuDef.id);
          },
          keydown: (event) => {
            if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              openMenu(menuDef.id, { focusFirst: true });
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              openMenu(menuDef.id, { focusLast: true });
            } else if (event.key === 'ArrowRight') {
              event.preventDefault();
              moveTop(1, menuDef.id);
            } else if (event.key === 'ArrowLeft') {
              event.preventDefault();
              moveTop(-1, menuDef.id);
            } else if (event.key === 'Escape') {
              closeMenu();
            }
          },
        },
      },
    );

    const popup = el('div.menu__popup', { id: popupId, role: 'menu', hidden: true, 'aria-label': menuDef.label });

    for (const item of menuDef.items) {
      if (isSeparator(item)) {
        popup.appendChild(el('div.menu__separator', { role: 'separator' }));
        continue;
      }
      const role = item.group ? 'menuitemradio' : item.check ? 'menuitemcheckbox' : 'menuitem';
      const node = el('button.menu__item', {
        type: 'button',
        role,
        'aria-checked': item.group || item.check ? 'false' : null,
        dataset: { item: item.id },
        on: {
          click: (event) => {
            event.stopPropagation();
            // 禁用项在程序化 dispatch 时也会触发监听器，这里显式拦截
            if (node.disabled) return;
            dispatch(item.id);
          },
          keydown: (event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              moveWithinPopup(popup, 1);
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              moveWithinPopup(popup, -1);
            } else if (event.key === 'Home') {
              event.preventDefault();
              const first = popup.querySelector('[role^="menuitem"]:not([disabled])');
              if (first) first.focus();
            } else if (event.key === 'End') {
              event.preventDefault();
              const items = popup.querySelectorAll('[role^="menuitem"]:not([disabled])');
              if (items.length > 0) items[items.length - 1].focus();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              closeMenu({ focusButton: true });
            } else if (event.key === 'ArrowRight') {
              event.preventDefault();
              moveTop(1);
            } else if (event.key === 'ArrowLeft') {
              event.preventDefault();
              moveTop(-1);
            }
          },
        },
      });
      node.appendChild(el('span.menu__item-label', { text: item.label }));
      if (item.shortcut) node.appendChild(el('span.menu__shortcut', { text: item.shortcut }));
      popup.appendChild(node);
      entries.set(item.id, node);
      if (item.group) {
        if (!groups.has(item.group)) groups.set(item.group, new Map());
        groups.get(item.group).set(item.id, node);
      }
    }

    menu.append(button, popup);
    container.appendChild(menu);
    menus.set(menuDef.id, { menu, button, popup });
  }

  function handleDocumentPointer(event) {
    if (!openId) return;
    if (!container.contains(event.target)) closeMenu();
  }

  doc.addEventListener('pointerdown', handleDocumentPointer, true);
  doc.addEventListener('focusin', handleDocumentPointer);
  doc.addEventListener('scroll', handleScroll, true);
  view?.addEventListener('resize', placePopup);
  view?.addEventListener('blur', closeMenu);

  return {
    close: closeMenu,
    isOpen() {
      return Boolean(openId);
    },
    /** 勾选项状态（音效 / 减少动画 / 问号标记）。 */
    setChecked(itemId, checked) {
      const node = entries.get(itemId);
      if (node) node.setAttribute('aria-checked', checked ? 'true' : 'false');
    },
    /** 单选项状态（难度、显示缩放）。 */
    setRadio(group, activeId) {
      for (const [itemId, node] of groups.get(group) ?? []) {
        node.setAttribute('aria-checked', itemId === activeId ? 'true' : 'false');
      }
    },
    setLabel(itemId, text) {
      const label = entries.get(itemId)?.querySelector('.menu__item-label');
      if (label && label.textContent !== text) label.textContent = text;
    },
    setEnabled(itemId, enabled) {
      const node = entries.get(itemId);
      if (!node) return;
      node.disabled = !enabled;
      node.setAttribute('aria-disabled', enabled ? 'false' : 'true');
    },
    getItem(itemId) {
      return entries.get(itemId) ?? null;
    },
    destroy() {
      doc.removeEventListener('pointerdown', handleDocumentPointer, true);
      doc.removeEventListener('focusin', handleDocumentPointer);
      doc.removeEventListener('scroll', handleScroll, true);
      view?.removeEventListener('resize', placePopup);
      view?.removeEventListener('blur', closeMenu);
      groups.clear();
      container.textContent = '';
      entries.clear();
      menus.clear();
      openId = null;
    },
  };
}
