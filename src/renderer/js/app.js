/**
 * Prateek-Term — macOS Terminal Emulator & SSH Connection Manager
 *
 * Copyright (c) 2026 Prateek Tripathi
 * Contact  : tripathiprateek@gmail.com
 * License  : Polyform Noncommercial License 1.0.0
 *            Personal/non-commercial use only.
 *            Attribution required in About screen for any derivative work.
 *            Commercial use requires prior written permission from the author.
 *
 * See LICENSE file in the project root for full license terms.
 */

/* global Terminal, FitAddon, WebLinksAddon, SearchAddon */

// ===== Themes =====

const THEMES = {
  'catppuccin-mocha': {
    label: 'Catppuccin Mocha',
    dark: true,
    ui: {
      '--bg-primary':    '#1e1e2e', '--bg-secondary':  '#181825',
      '--bg-tertiary':   '#11111b', '--bg-surface':    '#313244',
      '--bg-hover':      '#45475a', '--text-primary':  '#cdd6f4',
      '--text-secondary':'#a6adc8', '--text-muted':    '#6c7086',
      '--accent-blue':   '#89b4fa', '--accent-green':  '#a6e3a1',
      '--accent-red':    '#f38ba8', '--accent-yellow': '#f9e2af',
      '--accent-mauve':  '#cba6f7', '--accent-teal':   '#94e2d5',
      '--accent-peach':  '#fab387', '--border-color':  '#313244',
      '--border-subtle': '#25253a',
    },
    terminal: {
      background:'#1e1e2e', foreground:'#cdd6f4', cursor:'#f5e0dc',
      selectionBackground:'#45475a88', selectionForeground:'#cdd6f4',
      black:'#45475a',   red:'#f38ba8', green:'#a6e3a1', yellow:'#f9e2af',
      blue:'#89b4fa',    magenta:'#cba6f7', cyan:'#94e2d5', white:'#bac2de',
      brightBlack:'#585b70', brightRed:'#f38ba8', brightGreen:'#a6e3a1',
      brightYellow:'#f9e2af', brightBlue:'#89b4fa', brightMagenta:'#cba6f7',
      brightCyan:'#94e2d5',  brightWhite:'#a6adc8',
    },
    swatch: ['#1e1e2e','#cdd6f4','#f38ba8','#89b4fa'],
  },
  'dracula': {
    label: 'Dracula',
    dark: true,
    ui: {
      '--bg-primary':    '#282a36', '--bg-secondary':  '#21222c',
      '--bg-tertiary':   '#191a21', '--bg-surface':    '#44475a',
      '--bg-hover':      '#6272a4', '--text-primary':  '#f8f8f2',
      '--text-secondary':'#bfbfbf', '--text-muted':    '#6272a4',
      '--accent-blue':   '#6272a4', '--accent-green':  '#50fa7b',
      '--accent-red':    '#ff5555', '--accent-yellow': '#f1fa8c',
      '--accent-mauve':  '#bd93f9', '--accent-teal':   '#8be9fd',
      '--accent-peach':  '#ffb86c', '--border-color':  '#44475a',
      '--border-subtle': '#383a4a',
    },
    terminal: {
      background:'#282a36', foreground:'#f8f8f2', cursor:'#f8f8f2',
      selectionBackground:'#44475a88', selectionForeground:'#f8f8f2',
      black:'#21222c',   red:'#ff5555', green:'#50fa7b', yellow:'#f1fa8c',
      blue:'#bd93f9',    magenta:'#ff79c6', cyan:'#8be9fd', white:'#f8f8f2',
      brightBlack:'#6272a4', brightRed:'#ff6e6e', brightGreen:'#69ff94',
      brightYellow:'#ffffa5', brightBlue:'#d6acff', brightMagenta:'#ff92df',
      brightCyan:'#a4ffff',  brightWhite:'#ffffff',
    },
    swatch: ['#282a36','#f8f8f2','#ff5555','#bd93f9'],
  },
  'nord': {
    label: 'Nord',
    dark: true,
    ui: {
      '--bg-primary':    '#2e3440', '--bg-secondary':  '#272c36',
      '--bg-tertiary':   '#1f242d', '--bg-surface':    '#3b4252',
      '--bg-hover':      '#434c5e', '--text-primary':  '#eceff4',
      '--text-secondary':'#d8dee9', '--text-muted':    '#4c566a',
      '--accent-blue':   '#81a1c1', '--accent-green':  '#a3be8c',
      '--accent-red':    '#bf616a', '--accent-yellow': '#ebcb8b',
      '--accent-mauve':  '#b48ead', '--accent-teal':   '#88c0d0',
      '--accent-peach':  '#d08770', '--border-color':  '#3b4252',
      '--border-subtle': '#323844',
    },
    terminal: {
      background:'#2e3440', foreground:'#eceff4', cursor:'#88c0d0',
      selectionBackground:'#434c5e88', selectionForeground:'#eceff4',
      black:'#3b4252',   red:'#bf616a', green:'#a3be8c', yellow:'#ebcb8b',
      blue:'#81a1c1',    magenta:'#b48ead', cyan:'#88c0d0', white:'#e5e9f0',
      brightBlack:'#4c566a', brightRed:'#bf616a', brightGreen:'#a3be8c',
      brightYellow:'#ebcb8b', brightBlue:'#81a1c1', brightMagenta:'#b48ead',
      brightCyan:'#8fbcbb',  brightWhite:'#eceff4',
    },
    swatch: ['#2e3440','#eceff4','#bf616a','#88c0d0'],
  },
  'one-dark': {
    label: 'One Dark',
    dark: true,
    ui: {
      '--bg-primary':    '#282c34', '--bg-secondary':  '#21252b',
      '--bg-tertiary':   '#1a1e24', '--bg-surface':    '#2c313c',
      '--bg-hover':      '#3e4451', '--text-primary':  '#abb2bf',
      '--text-secondary':'#9da5b4', '--text-muted':    '#5c6370',
      '--accent-blue':   '#61afef', '--accent-green':  '#98c379',
      '--accent-red':    '#e06c75', '--accent-yellow': '#e5c07b',
      '--accent-mauve':  '#c678dd', '--accent-teal':   '#56b6c2',
      '--accent-peach':  '#d19a66', '--border-color':  '#3e4451',
      '--border-subtle': '#30343d',
    },
    terminal: {
      background:'#282c34', foreground:'#abb2bf', cursor:'#528bff',
      selectionBackground:'#3e445188', selectionForeground:'#abb2bf',
      black:'#3f4451',   red:'#e06c75', green:'#98c379', yellow:'#e5c07b',
      blue:'#61afef',    magenta:'#c678dd', cyan:'#56b6c2', white:'#d7dae0',
      brightBlack:'#4f5666', brightRed:'#e06c75', brightGreen:'#98c379',
      brightYellow:'#e5c07b', brightBlue:'#61afef', brightMagenta:'#c678dd',
      brightCyan:'#56b6c2',  brightWhite:'#ffffff',
    },
    swatch: ['#282c34','#abb2bf','#e06c75','#61afef'],
  },
  'gruvbox-dark': {
    label: 'Gruvbox Dark',
    dark: true,
    ui: {
      '--bg-primary':    '#282828', '--bg-secondary':  '#1d2021',
      '--bg-tertiary':   '#141617', '--bg-surface':    '#3c3836',
      '--bg-hover':      '#504945', '--text-primary':  '#ebdbb2',
      '--text-secondary':'#d5c4a1', '--text-muted':    '#928374',
      '--accent-blue':   '#83a598', '--accent-green':  '#b8bb26',
      '--accent-red':    '#fb4934', '--accent-yellow': '#fabd2f',
      '--accent-mauve':  '#d3869b', '--accent-teal':   '#8ec07c',
      '--accent-peach':  '#fe8019', '--border-color':  '#3c3836',
      '--border-subtle': '#32302f',
    },
    terminal: {
      background:'#282828', foreground:'#ebdbb2', cursor:'#ebdbb2',
      selectionBackground:'#50494588', selectionForeground:'#ebdbb2',
      black:'#282828',   red:'#cc241d', green:'#98971a', yellow:'#d79921',
      blue:'#458588',    magenta:'#b16286', cyan:'#689d6a', white:'#a89984',
      brightBlack:'#928374', brightRed:'#fb4934', brightGreen:'#b8bb26',
      brightYellow:'#fabd2f', brightBlue:'#83a598', brightMagenta:'#d3869b',
      brightCyan:'#8ec07c',  brightWhite:'#ebdbb2',
    },
    swatch: ['#282828','#ebdbb2','#fb4934','#83a598'],
  },
  'tokyo-night': {
    label: 'Tokyo Night',
    dark: true,
    ui: {
      '--bg-primary':    '#1a1b26', '--bg-secondary':  '#16161e',
      '--bg-tertiary':   '#13131a', '--bg-surface':    '#24283b',
      '--bg-hover':      '#292e42', '--text-primary':  '#c0caf5',
      '--text-secondary':'#a9b1d6', '--text-muted':    '#565f89',
      '--accent-blue':   '#7aa2f7', '--accent-green':  '#9ece6a',
      '--accent-red':    '#f7768e', '--accent-yellow': '#e0af68',
      '--accent-mauve':  '#bb9af7', '--accent-teal':   '#7dcfff',
      '--accent-peach':  '#ff9e64', '--border-color':  '#24283b',
      '--border-subtle': '#1e2030',
    },
    terminal: {
      background:'#1a1b26', foreground:'#c0caf5', cursor:'#c0caf5',
      selectionBackground:'#29304288', selectionForeground:'#c0caf5',
      black:'#15161e',   red:'#f7768e', green:'#9ece6a', yellow:'#e0af68',
      blue:'#7aa2f7',    magenta:'#bb9af7', cyan:'#7dcfff', white:'#a9b1d6',
      brightBlack:'#414868', brightRed:'#f7768e', brightGreen:'#9ece6a',
      brightYellow:'#e0af68', brightBlue:'#7aa2f7', brightMagenta:'#bb9af7',
      brightCyan:'#7dcfff',  brightWhite:'#c0caf5',
    },
    swatch: ['#1a1b26','#c0caf5','#f7768e','#7aa2f7'],
  },
  'solarized-dark': {
    label: 'Solarized Dark',
    dark: true,
    ui: {
      '--bg-primary':    '#002b36', '--bg-secondary':  '#00212b',
      '--bg-tertiary':   '#00181f', '--bg-surface':    '#073642',
      '--bg-hover':      '#0a4555', '--text-primary':  '#839496',
      '--text-secondary':'#657b83', '--text-muted':    '#586e75',
      '--accent-blue':   '#268bd2', '--accent-green':  '#859900',
      '--accent-red':    '#dc322f', '--accent-yellow': '#b58900',
      '--accent-mauve':  '#6c71c4', '--accent-teal':   '#2aa198',
      '--accent-peach':  '#cb4b16', '--border-color':  '#073642',
      '--border-subtle': '#003847',
    },
    terminal: {
      background:'#002b36', foreground:'#839496', cursor:'#839496',
      selectionBackground:'#0a455588', selectionForeground:'#839496',
      black:'#073642',   red:'#dc322f', green:'#859900', yellow:'#b58900',
      blue:'#268bd2',    magenta:'#d33682', cyan:'#2aa198', white:'#eee8d5',
      brightBlack:'#002b36', brightRed:'#cb4b16', brightGreen:'#586e75',
      brightYellow:'#657b83', brightBlue:'#839496', brightMagenta:'#6c71c4',
      brightCyan:'#93a1a1',  brightWhite:'#fdf6e3',
    },
    swatch: ['#002b36','#839496','#dc322f','#268bd2'],
  },
  'light': {
    label: 'GitHub Light',
    dark: false,
    ui: {
      '--bg-primary':    '#ffffff', '--bg-secondary':  '#f6f8fa',
      '--bg-tertiary':   '#eaeef2', '--bg-surface':    '#f6f8fa',
      '--bg-hover':      '#eaeef2', '--text-primary':  '#24292f',
      '--text-secondary':'#57606a', '--text-muted':    '#8c959f',
      '--accent-blue':   '#0969da', '--accent-green':  '#1a7f37',
      '--accent-red':    '#cf222e', '--accent-yellow': '#9a6700',
      '--accent-mauve':  '#8250df', '--accent-teal':   '#0969da',
      '--accent-peach':  '#bc4c00', '--border-color':  '#d0d7de',
      '--border-subtle': '#e5e8eb',
    },
    terminal: {
      background:'#ffffff', foreground:'#24292f', cursor:'#24292f',
      selectionBackground:'#0969da33', selectionForeground:'#24292f',
      black:'#24292f',   red:'#cf222e', green:'#1a7f37', yellow:'#9a6700',
      blue:'#0969da',    magenta:'#8250df', cyan:'#0969da', white:'#6e7781',
      brightBlack:'#57606a', brightRed:'#a40e26', brightGreen:'#116329',
      brightYellow:'#7d4e00', brightBlue:'#0550ae', brightMagenta:'#622cbc',
      brightCyan:'#1b7c83',  brightWhite:'#8c959f',
    },
    swatch: ['#ffffff','#24292f','#cf222e','#0969da'],
  },

  'catppuccin-latte': {
    label: 'Catppuccin Latte',
    dark: false,
    ui: {
      '--bg-primary':    '#eff1f5', '--bg-secondary':  '#e6e9ef',
      '--bg-tertiary':   '#dce0e8', '--bg-surface':    '#ccd0da',
      '--bg-hover':      '#bcc0cc', '--text-primary':  '#4c4f69',
      '--text-secondary':'#5c5f77', '--text-muted':    '#9ca0b0',
      '--accent-blue':   '#1e66f5', '--accent-green':  '#40a02b',
      '--accent-red':    '#d20f39', '--accent-yellow': '#df8e1d',
      '--accent-mauve':  '#8839ef', '--accent-teal':   '#179299',
      '--accent-peach':  '#fe640b', '--border-color':  '#ccd0da',
      '--border-subtle': '#d5d9e0',
    },
    terminal: {
      background:'#eff1f5', foreground:'#4c4f69', cursor:'#dc8a78',
      selectionBackground:'#1e66f533', selectionForeground:'#4c4f69',
      black:'#5c5f77',   red:'#d20f39', green:'#40a02b', yellow:'#df8e1d',
      blue:'#1e66f5',    magenta:'#ea76cb', cyan:'#179299', white:'#acb0be',
      brightBlack:'#6c6f85', brightRed:'#d20f39', brightGreen:'#40a02b',
      brightYellow:'#df8e1d', brightBlue:'#1e66f5', brightMagenta:'#8839ef',
      brightCyan:'#179299',  brightWhite:'#bcc0cc',
    },
    swatch: ['#eff1f5','#4c4f69','#d20f39','#1e66f5'],
  },

  'solarized-light': {
    label: 'Solarized Light',
    dark: false,
    ui: {
      '--bg-primary':    '#fdf6e3', '--bg-secondary':  '#eee8d5',
      '--bg-tertiary':   '#e8e0c8', '--bg-surface':    '#eee8d5',
      '--bg-hover':      '#ddd6c2', '--text-primary':  '#657b83',
      '--text-secondary':'#586e75', '--text-muted':    '#93a1a1',
      '--accent-blue':   '#268bd2', '--accent-green':  '#859900',
      '--accent-red':    '#dc322f', '--accent-yellow': '#b58900',
      '--accent-mauve':  '#6c71c4', '--accent-teal':   '#2aa198',
      '--accent-peach':  '#cb4b16', '--border-color':  '#d3cbb5',
      '--border-subtle': '#e0d9c7',
    },
    terminal: {
      background:'#fdf6e3', foreground:'#657b83', cursor:'#657b83',
      selectionBackground:'#268bd233', selectionForeground:'#657b83',
      black:'#073642',   red:'#dc322f', green:'#859900', yellow:'#b58900',
      blue:'#268bd2',    magenta:'#d33682', cyan:'#2aa198', white:'#eee8d5',
      brightBlack:'#002b36', brightRed:'#cb4b16', brightGreen:'#586e75',
      brightYellow:'#657b83', brightBlue:'#839496', brightMagenta:'#6c71c4',
      brightCyan:'#93a1a1',  brightWhite:'#fdf6e3',
    },
    swatch: ['#fdf6e3','#657b83','#dc322f','#268bd2'],
  },

  'one-light': {
    label: 'One Light',
    dark: false,
    ui: {
      '--bg-primary':    '#fafafa', '--bg-secondary':  '#f0f0f0',
      '--bg-tertiary':   '#e5e5e5', '--bg-surface':    '#e8e8e8',
      '--bg-hover':      '#d8d8d8', '--text-primary':  '#383a42',
      '--text-secondary':'#696c77', '--text-muted':    '#a0a1a7',
      '--accent-blue':   '#4078f2', '--accent-green':  '#50a14f',
      '--accent-red':    '#e45649', '--accent-yellow': '#c18401',
      '--accent-mauve':  '#a626a4', '--accent-teal':   '#0184bc',
      '--accent-peach':  '#d75f00', '--border-color':  '#d3d3d3',
      '--border-subtle': '#e0e0e0',
    },
    terminal: {
      background:'#fafafa', foreground:'#383a42', cursor:'#383a42',
      selectionBackground:'#4078f233', selectionForeground:'#383a42',
      black:'#383a42',   red:'#e45649', green:'#50a14f', yellow:'#c18401',
      blue:'#4078f2',    magenta:'#a626a4', cyan:'#0184bc', white:'#fafafa',
      brightBlack:'#4f525e', brightRed:'#e45649', brightGreen:'#50a14f',
      brightYellow:'#c18401', brightBlue:'#4078f2', brightMagenta:'#a626a4',
      brightCyan:'#0184bc',  brightWhite:'#ffffff',
    },
    swatch: ['#fafafa','#383a42','#e45649','#4078f2'],
  },

  'rose-pine-dawn': {
    label: 'Rosé Pine Dawn',
    dark: false,
    ui: {
      '--bg-primary':    '#faf4ed', '--bg-secondary':  '#fffaf3',
      '--bg-tertiary':   '#f2e9e1', '--bg-surface':    '#f2e9e1',
      '--bg-hover':      '#dfdad9', '--text-primary':  '#575279',
      '--text-secondary':'#797593', '--text-muted':    '#9893a5',
      '--accent-blue':   '#286983', '--accent-green':  '#56949f',
      '--accent-red':    '#b4637a', '--accent-yellow': '#ea9d34',
      '--accent-mauve':  '#907aa9', '--accent-teal':   '#56949f',
      '--accent-peach':  '#d7827e', '--border-color':  '#dfdad9',
      '--border-subtle': '#e8e3e1',
    },
    terminal: {
      background:'#faf4ed', foreground:'#575279', cursor:'#cecacd',
      selectionBackground:'#28698333', selectionForeground:'#575279',
      black:'#f2e9e1',   red:'#b4637a', green:'#56949f', yellow:'#ea9d34',
      blue:'#286983',    magenta:'#907aa9', cyan:'#56949f', white:'#575279',
      brightBlack:'#9893a5', brightRed:'#b4637a', brightGreen:'#56949f',
      brightYellow:'#ea9d34', brightBlue:'#286983', brightMagenta:'#907aa9',
      brightCyan:'#56949f',  brightWhite:'#575279',
    },
    swatch: ['#faf4ed','#575279','#b4637a','#286983'],
  },

  'tokyo-day': {
    label: 'Tokyo Day',
    dark: false,
    ui: {
      '--bg-primary':    '#e1e2e7', '--bg-secondary':  '#d5d6db',
      '--bg-tertiary':   '#c8c9ce', '--bg-surface':    '#cbccd1',
      '--bg-hover':      '#c0c1c6', '--text-primary':  '#3760bf',
      '--text-secondary':'#6172b0', '--text-muted':    '#848cb5',
      '--accent-blue':   '#2e7de9', '--accent-green':  '#587539',
      '--accent-red':    '#f52a65', '--accent-yellow': '#8c6c3e',
      '--accent-mauve':  '#9854f1', '--accent-teal':   '#007197',
      '--accent-peach':  '#b15c00', '--border-color':  '#c0c1c6',
      '--border-subtle': '#d0d1d6',
    },
    terminal: {
      background:'#e1e2e7', foreground:'#3760bf', cursor:'#3760bf',
      selectionBackground:'#2e7de933', selectionForeground:'#3760bf',
      black:'#3760bf',   red:'#f52a65', green:'#587539', yellow:'#8c6c3e',
      blue:'#2e7de9',    magenta:'#9854f1', cyan:'#007197', white:'#6172b0',
      brightBlack:'#848cb5', brightRed:'#f52a65', brightGreen:'#587539',
      brightYellow:'#8c6c3e', brightBlue:'#2e7de9', brightMagenta:'#9854f1',
      brightCyan:'#007197',  brightWhite:'#3760bf',
    },
    swatch: ['#e1e2e7','#3760bf','#f52a65','#2e7de9'],
  },

  'gruvbox-light': {
    label: 'Gruvbox Light',
    dark: false,
    ui: {
      '--bg-primary':    '#fbf1c7', '--bg-secondary':  '#f2e5bc',
      '--bg-tertiary':   '#ebdbb2', '--bg-surface':    '#ebdbb2',
      '--bg-hover':      '#d5c4a1', '--text-primary':  '#3c3836',
      '--text-secondary':'#504945', '--text-muted':    '#928374',
      '--accent-blue':   '#076678', '--accent-green':  '#79740e',
      '--accent-red':    '#9d0006', '--accent-yellow': '#b57614',
      '--accent-mauve':  '#8f3f71', '--accent-teal':   '#427b58',
      '--accent-peach':  '#af3a03', '--border-color':  '#d5c4a1',
      '--border-subtle': '#e0d2b0',
    },
    terminal: {
      background:'#fbf1c7', foreground:'#3c3836', cursor:'#3c3836',
      selectionBackground:'#07667833', selectionForeground:'#3c3836',
      black:'#fbf1c7',   red:'#9d0006', green:'#79740e', yellow:'#b57614',
      blue:'#076678',    magenta:'#8f3f71', cyan:'#427b58', white:'#3c3836',
      brightBlack:'#928374', brightRed:'#cc241d', brightGreen:'#98971a',
      brightYellow:'#d79921', brightBlue:'#458588', brightMagenta:'#b16286',
      brightCyan:'#689d6a',  brightWhite:'#3c3836',
    },
    swatch: ['#fbf1c7','#3c3836','#9d0006','#076678'],
  },

  'material-lighter': {
    label: 'Material Lighter',
    dark: false,
    ui: {
      '--bg-primary':    '#fafafa', '--bg-secondary':  '#f5f5f5',
      '--bg-tertiary':   '#eeeeee', '--bg-surface':    '#e0e0e0',
      '--bg-hover':      '#d6d6d6', '--text-primary':  '#212121',
      '--text-secondary':'#616161', '--text-muted':    '#9e9e9e',
      '--accent-blue':   '#1565c0', '--accent-green':  '#2e7d32',
      '--accent-red':    '#c62828', '--accent-yellow': '#f57f17',
      '--accent-mauve':  '#6a1b9a', '--accent-teal':   '#00695c',
      '--accent-peach':  '#e65100', '--border-color':  '#e0e0e0',
      '--border-subtle': '#eeeeee',
    },
    terminal: {
      background:'#fafafa', foreground:'#212121', cursor:'#272727',
      selectionBackground:'#1565c033', selectionForeground:'#212121',
      black:'#212121',   red:'#c62828', green:'#2e7d32', yellow:'#f57f17',
      blue:'#1565c0',    magenta:'#6a1b9a', cyan:'#00695c', white:'#bdbdbd',
      brightBlack:'#616161', brightRed:'#e53935', brightGreen:'#43a047',
      brightYellow:'#f9a825', brightBlue:'#1e88e5', brightMagenta:'#8e24aa',
      brightCyan:'#00897b',  brightWhite:'#eeeeee',
    },
    swatch: ['#fafafa','#212121','#c62828','#1565c0'],
  },
};

function applyTheme(themeId) {
  const theme = THEMES[themeId] || THEMES['catppuccin-mocha'];
  const root = document.documentElement;
  Object.entries(theme.ui).forEach(([k, v]) => root.style.setProperty(k, v));
  // Update all open terminal instances
  state.tabs.forEach((tab) => {
    if (tab.term) tab.term.options.theme = theme.terminal;
  });
  state.currentTheme = themeId;
}

// ===== Local Terminal Profile =====
const LOCAL_PROFILE_ID = '__local__';
// Profile values used as CSS class names / object keys (profiles may come from a remote lab).
const PROFILE_PROTOCOLS = new Set(['ssh', 'telnet', 'ftp', 'serial', 'local']);
const SSH_MODES = new Set(['terminal', 'sftp', 'scp']);

function getLocalProfile() {
  let localProfile = state.profiles.find(p => p.id === LOCAL_PROFILE_ID);
  if (!localProfile) {
    localProfile = {
      id: LOCAL_PROFILE_ID,
      name: 'Local',
      protocol: 'local',
      actions: []
    };
    state.profiles.push(localProfile);
  }
  return localProfile;
}

// ===== State =====
const state = {
  tabs: [],
  activeTabId: null,
  profiles: [],
  editingProfileId: null,
  sshMode: 'terminal',
  scpDirection: 'upload',
  authType: 'key',
  keyMode: 'file', // file | paste
  proxyAuthType: 'none', // 'none' | 'key' | 'password' — jump host auth mode
  currentPortForwards: [],  // port forward rules for profile being edited
  sidebarCollapsed: false,
  currentTags: [], // tags for the connection being edited
  activeTagFilter: null, // tag filter on sidebar
  collapsedGroups: {}, // track collapsed protocol groups
  currentActions: [],    // Array<{id, name, script}> — actions for profile being edited
  editingActionId: null, // null = new action, string id = editing existing

  groups: [],  // Array<Group>
  // Sidebar multi-select (for deleting several profiles at once).
  selectedProfileIds: new Set(),
  selectionAnchor: null,
  // Web lab only: {me, admin, items: {profileId: {holder, start, until}}}; null on desktop.
  reservations: null,
  resvClockOffset: 0,  // server time − this browser's time, so countdowns follow the server
  settings: {
    autoGroupByProtocol: true,  // Toggle in Settings
  },
};

// ===== Tab Grouping Helpers =====

function getProtocolColor(protocol) {
  const colorMap = {
    'local': '#45475a',   // Catppuccin Surface0
    'ssh': '#89b4fa',     // Catppuccin Blue
    'serial': '#f38ba8',  // Catppuccin Red
    'telnet': '#f9e2af',  // Catppuccin Yellow
    'ftp': '#a6e3a1',     // Catppuccin Green
  };
  return colorMap[protocol] || '#6c7086';
}

// Returns { id, name, color } for a tag-based group
function getTagGroupInfo(tag) {
  const tagName = tag.name || tag;
  const tagColor = tag.color || '#6c7086';
  const tagId = 'group-tag-' + tagName.toLowerCase().replace(/\s+/g, '-');
  return { id: tagId, name: tagName, color: tagColor };
}

// Tag-first grouping: use first tag if available, else fall back to protocol
function deriveGroupId(protocol, connectionProfile) {
  const tags = connectionProfile?.tags;
  if (tags && tags.length > 0) {
    return getTagGroupInfo(tags[0]).id;
  }
  if (protocol === 'local') return 'group-local';
  if (protocol === 'serial') return 'group-serial';
  return `group-${protocol}`;
}

// Used for session migration only (connectionProfiles not yet loaded)
function getDefaultGroupsForProtocols(protocols) {
  const groups = [];
  const PROTOCOL_ORDER = ['local', 'ssh', 'serial', 'telnet', 'ftp'];

  for (const proto of PROTOCOL_ORDER) {
    if (!protocols.includes(proto)) continue;

    groups.push({
      id: `group-${proto}`,
      name: proto.charAt(0).toUpperCase() + proto.slice(1),  // "ssh" → "SSH"
      protocol: proto,
      isAutoGroup: true,
      color: getProtocolColor(proto),
      isCollapsed: false,
      displayOrder: groups.length,
    });
  }
  return groups;
}

// Build groups from actual tabs (tag-aware, for re-grouping at runtime)
function buildGroupsFromTabs(tabs) {
  const seen = new Map(); // groupId → group object
  tabs.forEach(tab => {
    const gid = tab.groupId || deriveGroupId(tab.protocol || 'local', tab.connectionProfile);
    if (!seen.has(gid)) {
      const tags = tab.connectionProfile?.tags;
      if (tags && tags.length > 0) {
        const info = getTagGroupInfo(tags[0]);
        seen.set(gid, {
          id: info.id, name: info.name, protocol: null,
          isAutoGroup: true, color: info.color,
          isCollapsed: false, displayOrder: seen.size,
        });
      } else {
        const proto = tab.protocol || 'local';
        seen.set(gid, {
          id: gid, name: proto.charAt(0).toUpperCase() + proto.slice(1),
          protocol: proto, isAutoGroup: true, color: getProtocolColor(proto),
          isCollapsed: false, displayOrder: seen.size,
        });
      }
    }
  });
  return [...seen.values()];
}

let tabIdCounter = 0;

// Buffers for terminal events that arrive before the tab is registered in state.tabs.
// This handles the race where a process (e.g. SSH) fails immediately, sending data
// and an exit event before terminal:create IPC returns and the tab is pushed.
const pendingTerminalData = new Map(); // ptyId -> string[]
const pendingTerminalExit = new Map(); // ptyId -> { exitCode, signal }

// ===== Tab Bar Scroll =====

function initTabScrollButtons() {
  const bar    = document.getElementById('tabs-container');
  const btnL   = document.getElementById('tab-scroll-left');
  const btnR   = document.getElementById('tab-scroll-right');
  if (!bar || !btnL || !btnR) return;

  const STEP = 180; // px per click

  function updateButtons() {
    const overflows = bar.scrollWidth > bar.clientWidth + 2;
    btnL.classList.toggle('visible', overflows);
    btnR.classList.toggle('visible', overflows);
    btnL.disabled = bar.scrollLeft <= 0;
    btnR.disabled = bar.scrollLeft + bar.clientWidth >= bar.scrollWidth - 2;
  }

  btnL.addEventListener('click', () => {
    bar.scrollBy({ left: -STEP, behavior: 'smooth' });
  });
  btnR.addEventListener('click', () => {
    bar.scrollBy({ left: STEP, behavior: 'smooth' });
  });

  bar.addEventListener('scroll', updateButtons, { passive: true });

  // Re-check after layout changes (tabs added/removed/resized)
  new ResizeObserver(updateButtons).observe(bar);

  // Expose so renderTabBar can call it after DOM changes
  initTabScrollButtons._update = updateButtons;
}

// ===== DOM References =====
const dom = {
  tabsContainer: document.getElementById('tabs-container'),
  terminalContainer: document.getElementById('terminal-container'),
  btnNewTab: document.getElementById('btn-new-tab'),
  btnConnectionManager: document.getElementById('btn-connection-manager'),
  connectionModal: document.getElementById('connection-modal'),
  modalClose: document.getElementById('modal-close'),
  connectionForm: document.getElementById('connection-form'),
  profilesList: document.getElementById('profiles-list'),
  filterProtocol: document.getElementById('filter-protocol'),
  profilesSearchInput: document.getElementById('profiles-search-input'),
  btnNewProfile: document.getElementById('btn-new-profile'),
  btnSaveProfile: document.getElementById('btn-save-profile'),
  btnDeleteProfile: document.getElementById('btn-delete-profile'),
  connProtocol: document.getElementById('conn-protocol'),
  connName: document.getElementById('conn-name'),
  connHost: document.getElementById('conn-host'),
  connPort: document.getElementById('conn-port'),
  connUsername: document.getElementById('conn-username'),
  connPem: document.getElementById('conn-pem'),
  btnBrowsePem: document.getElementById('btn-browse-pem'),
  btnClearPem: document.getElementById('btn-clear-pem'),
  connPassword: document.getElementById('conn-password'),
  btnTogglePassword: document.getElementById('btn-toggle-password'),
  authKeySection: document.getElementById('auth-key-section'),
  authPasswordSection: document.getElementById('auth-password-section'),
  keyFileSection: document.getElementById('key-file-section'),
  keyPasteSection: document.getElementById('key-paste-section'),
  connPemText: document.getElementById('conn-pem-text'),
  connExtraOptions: document.getElementById('conn-extra-options'),
  connTelnetOptions: document.getElementById('conn-telnet-options'),
  connFTPOptions: document.getElementById('conn-ftp-options'),
  connSCPDirection: document.getElementById('conn-scp-direction'),
  connSCPLocal: document.getElementById('conn-scp-local'),
  connSCPRemote: document.getElementById('conn-scp-remote'),
  btnBrowseLocal: document.getElementById('btn-browse-local'),
  // Sections
  authSection: document.getElementById('auth-section'),
  sshModeSection: document.getElementById('ssh-mode-section'),
  sshCommonOptions: document.getElementById('ssh-common-options'),
  scpTransferSection: document.getElementById('scp-transfer-section'),
  telnetOptionsSection: document.getElementById('telnet-options-section'),
  ftpOptionsSection: document.getElementById('ftp-options-section'),
  serialOptionsSection: document.getElementById('serial-options-section'),
  cloudflareSection: document.getElementById('cloudflare-section'),
  cfAccessEnabled: document.getElementById('cf-access-enabled'),
  cfAccessBody: document.getElementById('cf-access-body'),
  cfStatus: document.getElementById('cf-status'),
  cfStatusIcon: document.getElementById('cf-status-icon'),
  cfStatusText: document.getElementById('cf-status-text'),
  cfPathRow: document.getElementById('cf-path-row'),
  cfPathInput: document.getElementById('cf-path-input'),
  btnCfDetect: document.getElementById('btn-cf-detect'),
  // Jump Host section
  jumpHostSection:        document.getElementById('jump-host-section'),
  proxyEnabled:           document.getElementById('proxy-enabled'),
  proxyBody:              document.getElementById('proxy-body'),
  proxyHost:              document.getElementById('proxy-host'),
  proxyPort:              document.getElementById('proxy-port'),
  proxyUsername:          document.getElementById('proxy-username'),
  proxyPemFile:           document.getElementById('proxy-pem-file'),
  btnBrowseProxyPem:      document.getElementById('btn-browse-proxy-pem'),
  btnClearProxyPem:       document.getElementById('btn-clear-proxy-pem'),
  proxyPasswordInput:     document.getElementById('proxy-password'),
  btnToggleProxyPassword: document.getElementById('btn-toggle-proxy-password'),
  proxyKeyRow:            document.getElementById('proxy-key-row'),
  proxyPasswordRow:       document.getElementById('proxy-password-row'),
  portForwardSection:  document.getElementById('port-forward-section'),
  pfRulesList:         document.getElementById('pf-rules-list'),
  btnAddPfRule:        document.getElementById('btn-add-pf-rule'),
  btnOpenChromeProxy:  document.getElementById('btn-open-chrome-proxy'),
  serialPort: document.getElementById('serial-port'),
  serialBaud: document.getElementById('serial-baud'),
  serialDatabits: document.getElementById('serial-databits'),
  serialStopbits: document.getElementById('serial-stopbits'),
  serialParity: document.getElementById('serial-parity'),
  serialFlow: document.getElementById('serial-flow'),
  // Option checkboxes
  optCompression: document.getElementById('opt-compression'),
  optVerbose: document.getElementById('opt-verbose'),
  optAgentForwarding: document.getElementById('opt-agent-forwarding'),
  optX11Forwarding: document.getElementById('opt-x11-forwarding'),
  optStrictHostOff: document.getElementById('opt-strict-host-off'),
  optKeepAlive: document.getElementById('opt-keep-alive'),
  optIpv4: document.getElementById('opt-ipv4'),
  optIpv6: document.getElementById('opt-ipv6'),
  optScpRecursive: document.getElementById('opt-scp-recursive'),
  optScpLegacy: document.getElementById('opt-scp-legacy'),
  // Tags
  connTagsList: document.getElementById('conn-tags-list'),
  connTagInput: document.getElementById('conn-tag-input'),
  connTagColor: document.getElementById('conn-tag-color'),
  btnAddTag: document.getElementById('btn-add-tag'),
  tagSuggestions: document.getElementById('tag-suggestions'),
  // Sidebar
  mainArea: document.getElementById('main-area'),
  hostsSidebar: document.getElementById('hosts-sidebar'),
  btnToggleSidebar: document.getElementById('btn-toggle-sidebar'),
  btnSidebarCollapse: document.getElementById('btn-sidebar-collapse'),
  btnSidebarExpand: document.getElementById('btn-sidebar-expand'),
  btnSidebarAdd: document.getElementById('btn-sidebar-add'),
  sidebarSearchInput: document.getElementById('sidebar-search-input'),
  sidebarTagFilters: document.getElementById('sidebar-tag-filters'),
  sidebarHostsList: document.getElementById('sidebar-hosts-list'),
  // Actions
  actionsSection:   document.getElementById('actions-section'),
  actionsList:      document.getElementById('actions-list'),
  btnAddAction:     document.getElementById('btn-add-action'),
  actionEditor:     document.getElementById('action-editor'),
  actionNameInput:  document.getElementById('action-name-input'),
  actionScriptInput:document.getElementById('action-script-input'),
  btnActionSave:    document.getElementById('btn-action-save'),
  btnActionCancel:  document.getElementById('btn-action-cancel'),
  btnImportActions: document.getElementById('btn-import-actions'),
  btnExportActions: document.getElementById('btn-export-actions'),
  // Update banner
  updateBanner:        document.getElementById('update-banner'),
  updateBannerText:    document.getElementById('update-banner-text'),
  updateBannerChannel: document.getElementById('update-banner-channel'),
  updateDownloadBtn:   document.getElementById('update-download-btn'),
  updateDismissBtn:    document.getElementById('update-dismiss-btn'),
  depsBanner:          document.getElementById('deps-banner'),
  depsBannerText:      document.getElementById('deps-banner-text'),
  depsDetails:         document.getElementById('deps-details'),
  depsDetailsBtn:      document.getElementById('deps-details-btn'),
  depsDismissBtn:      document.getElementById('deps-dismiss-btn'),
};

// ===== Terminal Management =====

function loadXtermCSS() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '../../node_modules/@xterm/xterm/css/xterm.css';
  document.head.appendChild(link);
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

async function loadXtermModules() {
  loadXtermCSS();
  await loadScript('../../node_modules/@xterm/xterm/lib/xterm.js');
  await loadScript('../../node_modules/@xterm/addon-fit/lib/addon-fit.js');
  await loadScript('../../node_modules/@xterm/addon-web-links/lib/addon-web-links.js');
  await loadScript('../../node_modules/@xterm/addon-search/lib/addon-search.js');
  await loadScript('../../node_modules/@xterm/addon-serialize/lib/addon-serialize.js');
}

function createTerminalInstance() {
  const activeTheme = THEMES[state.currentTheme] || THEMES['catppuccin-mocha'];
  const term = new Terminal({
    fontFamily: "'SF Mono', 'Menlo', 'Monaco', 'Cascadia Code', 'Consolas', monospace",
    fontSize: 14,
    lineHeight: 1.3,
    cursorBlink: true,
    cursorStyle: 'bar',
    allowProposedApi: true,
    scrollback: 5000,
    convertEol: false,
    theme: activeTheme.terminal,
  });

  const fitAddon = new FitAddon.FitAddon();
  // Hand clicks to the OS default browser. Without a handler the addon falls
  // back to window.open(), which Electron turns into an in-app BrowserWindow.
  const webLinksAddon = new WebLinksAddon.WebLinksAddon((event, uri) => {
    window.terminalAPI.openExternal(uri);
  });
  const searchAddon = new SearchAddon.SearchAddon();

  term.loadAddon(fitAddon);
  term.loadAddon(webLinksAddon);
  term.loadAddon(searchAddon);

  return { term, fitAddon, searchAddon };
}

// Cloudflare Access preflight: the SSH ProxyCommand runs cloudflared
// non-interactively and cannot log in, so a valid token must already be cached
// — otherwise the session dies at key exchange with an opaque error. If the
// token is missing/expired, offer to open the browser login first. Returns true
// when it's OK to proceed with the connection.
async function ensureCloudflareToken(profile) {
  const host = profile && profile.host;
  if (!host) return true;
  let st;
  try { st = await window.terminalAPI.cloudflaredTokenStatus(host); } catch { return true; }
  if (!st || st.status === 'valid') return true;
  const verb = st.status === 'expired' ? 'has expired' : 'is required';
  if (!confirm(`Cloudflare Access sign-in ${verb} for ${host}.\n\nOpen your browser to log in now?`)) return false;
  let res;
  try { res = await window.terminalAPI.cloudflaredLogin(host, profile.cloudflaredPath || null); }
  catch (e) { res = { ok: false, message: e.message }; }
  if (!res || !res.ok) {
    alert(`Cloudflare Access login failed:\n${(res && res.message) || 'unknown error'}`);
    return false;
  }
  return true;
}

/**
 * Parse OSC 7 — the standard shell-to-terminal cwd report:
 *   ESC ] 7 ; file://hostname/absolute/path ESC \
 * zsh/fish emit it by default; bash/sh need PROMPT_COMMAND (auto-injected for
 * SSH tabs after connect). The parsed path is the SCP drag-drop destination.
 *
 * Must be registered BEFORE any output reaches the terminal: an unhandled OSC 7
 * is echoed to the screen as raw text, and the cwd it carried is lost.
 */
function registerRemoteCwdParser(tab) {
  tab.term.parser.registerOscHandler(7, (data) => {
    try {
      // data = "file://hostname/absolute/path" (hostname optional)
      const m = /^file:\/\/[^/]*(\/.*)$/.exec(data);
      if (m) tab._remoteCwd = decodeURIComponent(m[1]);
    } catch { /* ignore malformed OSC 7 payload */ }
    return true; // mark handled so xterm doesn't echo it
  });
}

/**
 * Wire the interactions every terminal tab needs, whichever way it was built.
 *
 * createTab() and adoptTab() (tab tear-off) both produce a tab, and this block
 * used to live in createTab alone — so a torn-off tab silently lost its
 * right-click menu, middle-click paste, select-to-copy and drag-drop upload.
 * One call site each is what keeps them from drifting apart again.
 *
 * Deliberately NOT here: term.attachCustomKeyEventHandler. xterm keeps only one
 * such handler, and the serial path needs a different one — it relies on xterm's
 * native paste reaching term.onData, so it must not return false on Cmd/Ctrl+V.
 *
 * Call AFTER tab.ptyId is set: the local cwd poller is skipped without it.
 */
function wireTabInteractions(tab) {
  const { term, pane } = tab;

  // Drag-and-drop file upload for SSH tabs
  setupPaneDragDrop(pane, tab);

  // For local terminals: update tab name to current directory.
  // Trigger check 500ms after user presses Enter (cwd only changes on command).
  if (tab.protocol === 'local' && tab.ptyId) {
    const checkCwd = async () => {
      if (!tab.ptyId || tab._cwdPollStopped) return;
      try {
        const cwd = await window.terminalAPI.getRemoteCwd(tab.ptyId);
        if (cwd) {
          tab._cwdPath = cwd;  // full path → persisted for session restore
          const parts = cwd.split('/').filter(Boolean);
          const dirName = parts.pop() || '/';
          if (dirName !== tab._lastCwd) {
            tab._lastCwd = dirName;
            tab.name = dirName;
            const tabEl = document.querySelector(`.tab[data-tab-id="${tab.id}"]`);
            if (tabEl) {
              const titleEl = tabEl.querySelector('.tab-title');
              if (titleEl) titleEl.textContent = dirName;
            }
          }
        }
      } catch { /* ignore probe errors */ }
    };

    let cwdDebounce = null;
    tab._cwdEnterListener = term.onData((data) => {
      if (data === '\r' || data === '\n') {
        clearTimeout(cwdDebounce);
        cwdDebounce = setTimeout(checkCwd, 500);
      }
    });

    // Expose checkCwd so scheduleCwdRestore can trigger a post-cd name refresh.
    tab._checkCwd = checkCwd;

    // Proactive first probe: populate `_cwdPath` shortly after spawn so a quit
    // before the user ever presses Enter still persists a real path. Without
    // this, freshly-restored tabs saved `cwd: null` → next launch lands in $HOME.
    //
    // The handle is stored on the tab so scheduleCwdRestore can cancel it —
    // if a CWD restore is pending the probe would fire BEFORE the `cd` completes
    // and overwrite the tab name with the home-dir name (wrong).
    tab._cwdProbeTimer = setTimeout(checkCwd, 600);
  }

  // Auto-copy on selection (PuTTY / Linux terminal style)
  term.onSelectionChange(() => {
    const sel = term.getSelection();
    if (sel) navigator.clipboard.writeText(sel).catch(() => {});
  });

  // Right-click: always show context menu
  pane.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    showTerminalContextMenu(e.clientX, e.clientY, term, tab);
  });

  // Linux: Chromium natively pastes the X11 PRIMARY selection into xterm's
  // textarea on middle-click. Combined with our clipboard paste below that
  // yields a DOUBLE paste. Cancel the middle-button mousedown (its default
  // action is the native paste) so only our handler runs. Capture phase +
  // preventDefault only — never stopPropagation, so xterm still sees the event
  // for mouse-reporting apps (vim/tmux).
  if (window.terminalAPI && window.terminalAPI.platform === 'linux') {
    pane.addEventListener('mousedown', (e) => {
      if (e.button === 1) e.preventDefault();
    }, true);
  }

  // Middle-click: paste clipboard (PuTTY / Linux terminal style)
  pane.addEventListener('auxclick', (e) => {
    if (e.button !== 1) return;
    e.preventDefault();
    navigator.clipboard.readText().then((text) => {
      if (!text) return;
      if (tab.isSerial && tab.serialId) {
        window.terminalAPI.serialWrite(tab.serialId, text);
      } else if (tab.ptyId) {
        // Use term.paste() so bracketed paste mode is respected — this tells
        // the shell to treat the content as a single paste block rather than
        // individual keystrokes, preventing garbled multi-line content.
        term.paste(text);
      }
    }).catch(() => {});
  });

}

async function createTab(options = {}) {
  // Preflight Cloudflare Access before building any tab UI.
  const _cfp = options.connectionProfile;
  if (_cfp && _cfp.protocol === 'ssh' && _cfp.cloudflareAccess && _cfp.host) {
    if (!(await ensureCloudflareToken(_cfp))) return null;
  }

  const tabId = ++tabIdCounter;
  const protocol = options.protocol || 'local';
  const isSerial = protocol === 'serial';

  const defaultName = isSerial
    ? `${(options.connectionProfile?.serialPort || 'serial').split('/').pop()} @ ${options.connectionProfile?.baudRate || '115200'}`
    : (protocol === 'local' ? 'Terminal' : options.host || 'Connection');
  // Web, more than one lab: "<lab> · <name>" (labs-ui.js).
  const name = typeof labTabTitle === 'function' ? labTabTitle(options.name || defaultName) : (options.name || defaultName);

  const pane = document.createElement('div');
  pane.className = 'terminal-pane';
  pane.id = `terminal-pane-${tabId}`;
  dom.terminalContainer.appendChild(pane);

  // Filter bar (created for every tab; only shown for serial tabs when activated)
  const filterBar = document.createElement('div');
  filterBar.className = 'serial-filter-bar hidden';
  filterBar.innerHTML = `
    <svg class="filter-icon" width="13" height="13" viewBox="0 0 24 24"
         fill="none" stroke="currentColor" stroke-width="2.5">
      <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>
    </svg>
    <input class="filter-input" type="text" placeholder="Filter output… (text or /regex/)" spellcheck="false">
    <button class="filter-regex-btn" title="Toggle regex mode">.*</button>
    <span class="filter-stats"></span>
    <button class="filter-clear-btn" title="Disable filter">✕</button>
  `;
  pane.appendChild(filterBar);

  // xterm renders into the viewport div (flex:1 sibling of filter bar)
  const viewport = document.createElement('div');
  viewport.className = 'terminal-viewport';
  pane.appendChild(viewport);

  const { term, fitAddon, searchAddon } = createTerminalInstance();
  term.open(viewport);

  const tab = {
    id: tabId,
    ptyId: null,
    serialId: null,
    isSerial,
    protocol,
    name,
    term,
    fitAddon,
    searchAddon,
    pane,
    filterBar,
    connectionProfile: options.connectionProfile || (protocol === 'local' ? getLocalProfile() : null),
    activeTransferId: null,
    // Serial output filter state
    filterActive:     false,
    filterPattern:    '',
    filterIsRegex:    false,
    filterLineBuffer: '',
    filterMatchCount: 0,
    filterTotalCount: 0,
    _filterRegex:     null,

    
    groupId: options.groupId || deriveGroupId(protocol, options.connectionProfile),
    displayOrder: state.tabs.length,
    // Remote cwd tracked via OSC 7 escape sequence emitted by the shell.
    // Used as SCP drag-drop destination when present. See registerOscHandler below.
    _remoteCwd: null,
    // Full local cwd path (for session restore). Distinct from `_lastCwd`
    // which holds only the basename (used for tab title display).
    _cwdPath: null,
  };

  registerRemoteCwdParser(tab);

  if (isSerial) {
    // --- Serial path ---
    const cp = options.connectionProfile;
    let serialResult;
    try {
      serialResult = await window.terminalAPI.serialConnect({
        profileId: cp.id,   // web: the server opens the stored profile's port (desktop ignores it)
        port: cp.serialPort,
        baudRate: cp.baudRate,
        dataBits: cp.dataBits,
        stopBits: cp.stopBits,
        parity: cp.parity,
        rtscts: cp.flowControl === 'hardware',
        xon: cp.flowControl === 'software',
      });
    } catch (err) {
      term.write(`\r\n\x1b[31m[Failed to open serial port: ${err.message}]\x1b[0m\r\n`);
      tab.ptyId = null;
      state.tabs.push(tab);
      renderTabBar();  // Render all tabs in groups
      activateTab(tabId);
      return;
    }

    tab.serialId = serialResult.id;

    // Wire serial filter bar controls
    const filterInput    = filterBar.querySelector('.filter-input');
    const filterRegexBtn = filterBar.querySelector('.filter-regex-btn');
    const filterClearBtn = filterBar.querySelector('.filter-clear-btn');

    filterInput.addEventListener('input', () => {
      tab.filterPattern    = filterInput.value;
      tab._filterRegex     = null;
      tab.filterMatchCount = 0;
      tab.filterTotalCount = 0;
      if (tab.filterIsRegex && tab.filterPattern) {
        try {
          tab._filterRegex = new RegExp(tab.filterPattern, 'i');
          filterInput.classList.remove('invalid');
        } catch {
          filterInput.classList.add('invalid');
          // invalid regex → show all lines until user corrects it
        }
      } else {
        filterInput.classList.remove('invalid');
      }
      updateSerialFilterStats(tab);
    });

    filterInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') disableSerialFilter(tab);
    });

    filterRegexBtn.addEventListener('click', () => {
      tab.filterIsRegex = !tab.filterIsRegex;
      tab._filterRegex  = null;
      filterRegexBtn.classList.toggle('active', tab.filterIsRegex);
      filterInput.dispatchEvent(new Event('input')); // re-validate
    });

    filterClearBtn.addEventListener('click', () => disableSerialFilter(tab));

    const removeDataListener = window.terminalAPI.onSerialData(({ id, data }) => {
      if (id !== tab.serialId) return;
      // Raw data is always logged before filtering (filter only affects display)
      if (tab.logId) window.terminalAPI.logWrite(tab.logId, data);
      if (tab.filterActive && tab.filterPattern) {
        writeSerialFiltered(tab, data);
      } else {
        term.write(data);
      }
    });
    const removeExitListener = window.terminalAPI.onSerialExit(({ id, error }) => {
      if (id !== tab.serialId) return;
      term.write(`\r\n\x1b[31m[Serial port closed${error ? ': ' + error : ''}]\x1b[0m\r\n`);
      tab.serialId = null;
      if (typeof removeDataListener === 'function') removeDataListener();
      if (typeof removeExitListener === 'function') removeExitListener();
      showExitMessage(tab, null);
    });

    // Use tab.serialId (not a local const) so reconnect can update it transparently
    term.onData((data) => {
      if (tab.serialId) window.terminalAPI.serialWrite(tab.serialId, data);
    });

    // Clipboard shortcuts for serial.
    // Cmd+V is handled by xterm's native paste event → term.onData → serialWrite.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown') return true;
      if ((e.metaKey || e.ctrlKey) && e.key === 'c') {
        if (term.hasSelection()) {
          navigator.clipboard.writeText(term.getSelection()).catch(() => {});
          return false;
        }
        return true;
      }
      return true;
    });

    setTimeout(() => fitAddon.fit(), 50);

  } else {
    // --- PTY path (SSH / Telnet / FTP / local) ---
    let shellCommand = null;
    let shellArgs = [];
    let extraEnv = {};

    let cleanupFiles = [];
    if (options.connectionProfile && options.connectionProfile.protocol !== 'local') {
      const commandInfo = await window.terminalAPI.connect(options.connectionProfile);
      shellCommand  = commandInfo.command;
      shellArgs     = commandInfo.args;
      extraEnv      = commandInfo.env || {};
      cleanupFiles  = commandInfo._cleanupFiles || [];
    }

    // Pre-fit: get correct dimensions before spawning the PTY.
    // The pane is display:block (visibility:hidden) so the container has real
    // layout dimensions and xterm has already measured cell size via term.open().
    // Without this, term.cols/rows default to 80×24 and the shell starts narrow.
    const proposed = fitAddon.proposeDimensions();
    if (proposed && proposed.cols > 0) {
      term.resize(proposed.cols, proposed.rows);
    }

    const ptyOptions = {
      cols: term.cols,
      rows: term.rows,
      cwd: options.cwd || null,
      // Main types any saved password, looked up from the stored profile by id,
      // so this renderer never needs to hold one.
      connectionProfile: options.connectionProfile || null,
      profileId: options.connectionProfile ? options.connectionProfile.id : null,
    };

    if (shellCommand) {
      ptyOptions.shell         = shellCommand;
      ptyOptions.args          = shellArgs;
      ptyOptions.env           = extraEnv;
      ptyOptions._cleanupFiles = cleanupFiles;
    } else if (settingsState.defaultShell) {
      // Local tab and the user picked a shell — otherwise the main process
      // falls back to $SHELL on its own.
      ptyOptions.shell = settingsState.defaultShell;
    }

    let result;
    try {
      result = await window.terminalAPI.createTerminal(ptyOptions);
    } catch (err) {
      // e.g. the web client refusing a local shell: say so in the tab, not silently.
      term.write(`\r\n\x1b[31m[Could not open terminal: ${err.message}]\x1b[0m\r\n`);
      tab.ptyId = null;
      state.tabs.push(tab);
      renderTabBar();
      activateTab(tabId);
      return tab;
    }
    tab.ptyId = result.id;

    // Main types any saved password (session-manager armPasswords) and says
    // whether authentication is still pending; the OSC 7 injection waits for it.
    const cp = options.connectionProfile;
    tab._authPending = !!result.authPending;
    // Cloudflare Access tab: capture a rolling output tail so a failed connect
    // can be translated into an actionable hint on exit.
    if (cp && cp.protocol === 'ssh' && cp.cloudflareAccess) tab._cfHost = cp.host;

    // Show the exact command being run so SSH errors are self-explanatory
    if (shellCommand && result.debugCmd) {
      term.writeln(`\x1b[90m▶ ${result.debugCmd}\x1b[0m`);
    }

    // Use tab.ptyId (not a local const) so reconnect can update it transparently
    term.onData((data) => {
      if (!tab.ptyId) return;
      // While the OSC 7 cwd-reporter is being injected the shell has echo OFF
      // for a brief window. If the user types/pastes into that window the bytes
      // interleave with the injected setup line and can corrupt it (worst case
      // leaving echo off → terminal looks hung). Hold input until injection
      // completes, then flush it. A safety timer guarantees the flush so held
      // input can never be lost or block the terminal permanently.
      if (tab._oscInjecting) { tab._oscHeldInput = (tab._oscHeldInput || '') + data; return; }
      window.terminalAPI.sendInput(tab.ptyId, data);
    });

    // For SSH tabs: auto-inject a shell-agnostic cwd reporter.
    //
    // This must work on: bash, zsh, ash (busybox/dropbear on NTC-502 etc),
    // dash, ksh. PROMPT_COMMAND alone is bash-only, so we ALSO override
    // `cd` with a wrapper function — which works on every POSIX shell.
    //
    // ── Hiding the injection ───────────────────────────────────────────
    // To keep the terminal clean, the injection runs in two phases:
    //   1. Send `stty -echo` → shell stops echoing typed chars
    //   2. Send the real setup → invisible (no echo), ends with:
    //        • `stty echo` to restore echo for the user
    //        • `printf '\e[2F\e[0J'` to wipe the visible `stty -echo` line
    // Result: one brief flicker of ` stty -echo` then a clean prompt.
    // Leading space → HISTCONTROL=ignorespace / HIST_IGNORE_SPACE skips history.
    //
    // ── Why the injected functions ─────────────────────────────────────
    //   • _pt_cwd() emits OSC 7 with current $PWD (captured by xterm parser)
    //   • cd() override calls _pt_cwd after every cd — works on every POSIX shell
    //   • _pt_cwd fired once immediately so we know cwd at login
    //   • PROMPT_COMMAND prepend catches pushd/popd/scripts (bash-only, belt-and-suspenders)
    //
    // Fires once, ~1.5s after connect (gives prompt time to appear).
    if (protocol === 'ssh') {
      injectOscCwdReporter(tab);
    }

    // Clipboard shortcuts — must be set up after ptyId is known.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown') return true;
      // Cmd/Ctrl+C: copy selection if present; otherwise let it reach the PTY as
      // SIGINT (matches Windows Terminal: copy-on-selection, else interrupt).
      if ((e.metaKey || e.ctrlKey) && e.key === 'c') {
        if (term.hasSelection()) {
          navigator.clipboard.writeText(term.getSelection()).catch(() => {});
          return false;
        }
        return true;
      }
      // Cmd/Ctrl+V: return false so xterm does NOT fire its own internal paste on
      // top of the Electron menu role:paste event (which already delivers one
      // paste). This prevents the double-paste that garbles multi-line content.
      if ((e.metaKey || e.ctrlKey) && e.key === 'v') {
        return false;
      }
      return true;
    });

  }

  state.tabs.push(tab);
  flushPendingTerminalEvents(tab);
  renderTabBar();  // Render all tabs in groups
  activateTab(tabId);

  const resizeObserver = new ResizeObserver(() => {
    if (state.activeTabId === tabId) {
      // rAF ensures layout has settled before FitAddon measures the container,
      // preventing cols miscalculation that causes wrong line-wrap points
      requestAnimationFrame(() => {
        fitAddon.fit();
        if (tab.ptyId) window.terminalAPI.resizeTerminal(tab.ptyId, term.cols, term.rows);
      });
    }
  });
  resizeObserver.observe(pane);
  tab.resizeObserver = resizeObserver;

  wireTabInteractions(tab);

  return tab;
}

// ===== Drag-and-Drop File Upload =====

// ===== Upload Queue (multi-file / directory support) =====

function startUploadQueue(items, pane, tab) {
  tab.uploadQueue = [...items];
  tab.uploadTotal = items.length;
  tab.uploadIndex = 0;
  processNextUpload(pane, tab);
}

async function processNextUpload(pane, tab) {
  if (tab.uploadIndex >= (tab.uploadQueue || []).length) return;
  const { filePath, name } = tab.uploadQueue[tab.uploadIndex];
  const label = tab.uploadTotal > 1
    ? `${name}  (${tab.uploadIndex + 1} of ${tab.uploadTotal})`
    : name;
  // Show the resolved destination in the overlay so the user can see where
  // the file is going (and catch misconfigured destinations early).
  const destDisplay = tab._uploadRemoteCwd ? `${tab._uploadRemoteCwd}/` : '~/';
  showUploadProgressOverlay(pane, label, tab, destDisplay);
  const result = await window.terminalAPI.scpUpload(
    filePath, name, tab._uploadProfile, tab._uploadRemoteCwd
  );
  if (result.error) {
    completeUploadOverlay(pane, false, result.error, destDisplay);
    tab.uploadQueue = [];
    return;
  }
  tab.activeTransferId = result.transferId;
  pane.dataset.transferId = String(result.transferId);
}

function advanceUploadQueue(tab, pane, success, error) {
  tab.activeTransferId = null;
  delete pane.dataset.transferId;
  // Resolve destination once more for success/error overlay (same as processNextUpload)
  const destDisplay = tab._uploadRemoteCwd ? `${tab._uploadRemoteCwd}/` : '~/';
  if (!success) {
    completeUploadOverlay(pane, false, error, destDisplay);
    tab.uploadQueue = [];
    return;
  }
  tab.uploadIndex = (tab.uploadIndex || 0) + 1;
  if (tab.uploadIndex < (tab.uploadQueue || []).length) {
    processNextUpload(pane, tab);
  } else {
    completeUploadOverlay(pane, true, null, destDisplay);
    tab.uploadQueue = [];
  }
}

function setupPaneDragDrop(pane, tab) {
  // Use capture:true so these fire in the top-down phase, before xterm.js
  // can stop bubbling on its canvas/viewport elements.
  const CAPTURE = { capture: true };

  pane.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }, CAPTURE);

  pane.addEventListener('dragenter', (e) => {
    e.preventDefault();
    // relatedTarget is the element the cursor came FROM.
    // Only show overlay when entering pane from outside (not moving between children).
    if (!pane.contains(e.relatedTarget) && isSSHTab(tab)) {
      showDropZoneOverlay(pane);
    }
  }, CAPTURE);

  pane.addEventListener('dragleave', (e) => {
    e.preventDefault();
    // relatedTarget is the element the cursor is going TO.
    // Only hide overlay when the cursor fully leaves the pane.
    if (!pane.contains(e.relatedTarget)) {
      removeOverlay(pane, 'drop-zone-overlay');
    }
  }, CAPTURE);

  pane.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    removeOverlay(pane, 'drop-zone-overlay');

    if (!isSSHTab(tab)) {
      showTransferToast(pane, 'File upload is only available for SSH connections', true);
      return;
    }

    if (tab.activeTransferId) {
      showTransferToast(pane, 'A transfer is already in progress', true);
      return;
    }

    const items = Array.from(e.dataTransfer.files)
      .map(f => ({ filePath: window.terminalAPI.getPathForFile(f), name: f.name }))
      .filter(i => i.filePath);

    if (items.length === 0) {
      showTransferToast(pane, 'No files detected — try again', true);
      return;
    }

    // Prepare profile for SCP (handle pasted key)
    const profile = { ...tab.connectionProfile };
    if (profile.pemText && !profile.pemFile) {
      profile.pemFile = await window.terminalAPI.saveTempKey(profile.pemText);
    }

    // Destination priority:
    //   1. tab._remoteCwd — live-tracked via OSC 7 escapes from the remote shell
    //      (e.g. user did `cd /tmp` in the SSH session → uploads go to /tmp)
    //   2. profile.remotePath — user-configured fallback in the connection profile
    //   3. null → SCP handler defaults to ~/ on the remote host
    // Do NOT call getRemoteCwd here — for SSH tabs that returns the LOCAL cwd
    // of the ssh client process, not the remote server directory.
    const remoteCwd = tab._remoteCwd || profile.remotePath || null;

    tab._uploadProfile   = profile;
    tab._uploadRemoteCwd = remoteCwd;
    startUploadQueue(items, pane, tab);
  }, CAPTURE);
}

function isSSHTab(tab) {
  return tab.connectionProfile &&
    tab.connectionProfile.protocol === 'ssh';
}

function showDropZoneOverlay(pane) {
  if (pane.querySelector('.drop-zone-overlay')) return;
  const overlay = document.createElement('div');
  overlay.className = 'drop-zone-overlay';
  overlay.innerHTML = `
    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
      <polyline points="16 16 12 12 8 16"></polyline>
      <line x1="12" y1="12" x2="12" y2="21"></line>
      <path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"></path>
    </svg>
    <span>Drop files or folders to upload via SCP</span>
  `;
  pane.appendChild(overlay);
}

function showUploadProgressOverlay(pane, fileName, tab, destPath) {
  removeOverlay(pane, 'upload-progress-overlay');
  const overlay = document.createElement('div');
  overlay.className = 'upload-progress-overlay';
  const destDisplay = destPath ? `→ ${escapeHtml(destPath)}` : '→ ~/';
  overlay.innerHTML = `
    <div class="upload-info">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="16 16 12 12 8 16"></polyline>
        <line x1="12" y1="12" x2="12" y2="21"></line>
        <path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"></path>
      </svg>
      <span class="upload-file-name">${escapeHtml(fileName)}</span>
      <span class="upload-dest" title="Destination path">${destDisplay}</span>
      <span class="upload-percent">0%</span>
    </div>
    <div class="upload-progress-bar">
      <div class="upload-progress-fill" style="width: 0%"></div>
    </div>
    <div class="upload-status-message" style="display:none;"></div>
    <button class="upload-cancel-btn" title="Cancel transfer">&times;</button>
  `;
  overlay.querySelector('.upload-cancel-btn').addEventListener('click', () => {
    if (tab.activeTransferId) {
      window.terminalAPI.scpCancel(tab.activeTransferId);
      tab.activeTransferId = null;
    }
    removeOverlay(pane, 'upload-progress-overlay');
  });
  pane.appendChild(overlay);
}

function updateUploadProgress(pane, percent) {
  const overlay = pane.querySelector('.upload-progress-overlay');
  if (!overlay) return;
  const fill = overlay.querySelector('.upload-progress-fill');
  const pctText = overlay.querySelector('.upload-percent');
  if (fill) fill.style.width = percent + '%';
  if (pctText) pctText.textContent = percent + '%';
}

function completeUploadOverlay(pane, success, error, destPath) {
  const overlay = pane.querySelector('.upload-progress-overlay');
  if (!overlay) return;

  const statusEl = overlay.querySelector('.upload-status-message');

  if (success) {
    overlay.classList.add('success');
    const fill = overlay.querySelector('.upload-progress-fill');
    const pctText = overlay.querySelector('.upload-percent');
    if (fill) fill.style.width = '100%';
    if (pctText) pctText.textContent = 'Done';
    // Show the destination path where the file was copied
    if (statusEl) {
      const shown = destPath || '~/';
      statusEl.textContent = `Copied to ${shown}`;
      statusEl.style.display = 'block';
    }
    const cancelBtn = overlay.querySelector('.upload-cancel-btn');
    if (cancelBtn) cancelBtn.remove();
    // Leave success toast up longer so the user can read the path
    setTimeout(() => removeOverlay(pane, 'upload-progress-overlay'), 5000);
  } else {
    overlay.classList.add('error');
    const pctText = overlay.querySelector('.upload-percent');
    if (pctText) pctText.textContent = 'Failed';
    // Show the actual error message (e.g. "Read-only file system", "No route to host")
    if (statusEl) {
      statusEl.textContent = error ? String(error) : 'Upload failed (no details)';
      statusEl.style.display = 'block';
    }
    const cancelBtn = overlay.querySelector('.upload-cancel-btn');
    if (cancelBtn) {
      cancelBtn.textContent = 'Dismiss';
      cancelBtn.addEventListener('click', () => removeOverlay(pane, 'upload-progress-overlay'));
    }
  }
}

function showTransferToast(pane, message, isError) {
  const toast = document.createElement('div');
  toast.className = 'upload-toast' + (isError ? ' error' : '');
  toast.textContent = message;
  pane.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

function removeOverlay(pane, className) {
  const el = pane.querySelector('.' + className);
  if (el) el.remove();
}


function ensureGroupsInitialized() {
  if (!state.groups) state.groups = [];

  // Collect all groupIds that tabs need
  state.tabs.forEach(tab => {
    if (!tab.groupId) {
      tab.groupId = deriveGroupId(tab.protocol, tab.connectionProfile);
    }
    // Add group if tab's groupId has no corresponding group
    const groupExists = state.groups.some(g => g.id === tab.groupId);
    if (!groupExists) {
      const tags = tab.connectionProfile?.tags;
      if (tags && tags.length > 0) {
        const info = getTagGroupInfo(tags[0]);
        state.groups.push({
          id: info.id, name: info.name, protocol: null,
          isAutoGroup: true, color: info.color,
          isCollapsed: false, displayOrder: state.groups.length,
        });
      } else {
        const proto = tab.protocol || 'local';
        state.groups.push({
          id: tab.groupId,
          name: proto.charAt(0).toUpperCase() + proto.slice(1),
          protocol: proto,
          isAutoGroup: true,
          color: getProtocolColor(proto),
          isCollapsed: false,
          displayOrder: state.groups.length,
        });
      }
    }
  });
}


function renderTabBar() {
  // Ensure groups are initialized
  ensureGroupsInitialized();

  // Clear existing tabs
  dom.tabsContainer.innerHTML = '';

  // If no groups defined, return empty tab bar
  if (!state.groups || state.groups.length === 0) {
    return;
  }

  // Sort groups by displayOrder, skip empty ones
  const sortedGroups = [...state.groups]
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .filter(g => state.tabs.some(t => t.groupId === g.id));

  for (let i = 0; i < sortedGroups.length; i++) {
    const group = sortedGroups[i];

    // Render group container
    const groupEl = document.createElement('div');
    groupEl.className = 'tab-group';
    groupEl.dataset.groupId = group.id;
    if (state.collapsedGroups[group.id]) {
      groupEl.classList.add('collapsed');
    }

    // Group label chip (colored, shows group name)
    const separator = document.createElement('div');
    separator.className = 'tab-group-separator';
    separator.style.borderLeftColor = group.color;
    separator.style.color = group.color;
    const labelEl = document.createElement('span');
    labelEl.className = 'tab-group-label';
    labelEl.textContent = group.name.toUpperCase();
    separator.appendChild(labelEl);
    separator.title = group.name;
    separator.addEventListener('click', () => toggleGroupCollapsed(group.id));
    groupEl.appendChild(separator);

    // Render tabs in this group
    const tabsInGroup = state.tabs
      .filter(t => t.groupId === group.id)
      .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));

    for (const tab of tabsInGroup) {
      renderTab(tab, groupEl);  // Append to group, not container
    }

    dom.tabsContainer.appendChild(groupEl);

    // Add separator between groups (except after last)
    if (i < sortedGroups.length - 1) {
      const groupSep = document.createElement('div');
      groupSep.className = 'tab-group-divider';
      dom.tabsContainer.appendChild(groupSep);
    }
  }

  // Refresh scroll-arrow visibility after DOM is fully populated.
  // rAF ensures the browser has laid out the new tab widths first.
  requestAnimationFrame(() => {
    if (initTabScrollButtons._update) initTabScrollButtons._update();
  });
}

function renderTab(tab, parentEl = null) {
  const tabEl = document.createElement('div');
  tabEl.className = 'tab';
  tabEl.dataset.tabId = tab.id;

  const protocolBadge = document.createElement('span');
  protocolBadge.className = `tab-protocol ${tab.protocol}`;
  protocolBadge.textContent = tab.protocol.toUpperCase();

  const titleSpan = document.createElement('span');
  titleSpan.className = 'tab-title';
  titleSpan.textContent = tab.name;

  const closeBtn = document.createElement('button');
  closeBtn.className = 'tab-close';
  closeBtn.textContent = '\u00d7';
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closeTab(tab.id);
  });

  tabEl.addEventListener('click', () => activateTab(tab.id));

  tabEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    showTabContextMenu(e.clientX, e.clientY, tab);
  });

  // Drag tab downward to tear it off into a new window
  tabEl.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();

    const DRAG_START_PX = 8;
    const TEAROFF_PX    = 70; // px below tab bar bottom triggers tear-off
    let dragging = false;
    let tearOff  = false;
    let ghost    = null;

    let lastHighlightedGroup = null;  // Track currently highlighted group

    const onMove = (ev) => {
      const dy = Math.abs(ev.clientY - e.clientY);
      const dx = Math.abs(ev.clientX - e.clientX);
      if (!dragging && (dy > DRAG_START_PX || dx > DRAG_START_PX)) {
        dragging = true;
        ghost = document.createElement('div');
        ghost.className = 'tab-drag-ghost';
        ghost.textContent = tab.name;
        document.body.appendChild(ghost);
      }
      if (!ghost) return;
      ghost.style.left = `${ev.clientX}px`;
      ghost.style.top  = `${ev.clientY + 14}px`;
      const tabBarBottom = dom.tabsContainer.getBoundingClientRect().bottom;
      if (ev.clientY > tabBarBottom + TEAROFF_PX) {
        tearOff = true;
        ghost.classList.add('tear-off');
        ghost.textContent = `${tab.name}  →  New Window`;
        // Clear group highlight when going into tear-off
        if (lastHighlightedGroup) {
          lastHighlightedGroup.classList.remove('drop-target');
          lastHighlightedGroup = null;
        }
      } else {
        tearOff = false;
        ghost.classList.remove('tear-off');
        ghost.textContent = tab.name;
        // Highlight drop target group (NEW)
        const targetGroupEl = document.elementFromPoint(ev.clientX, ev.clientY)
          ?.closest('.tab-group');
        if (targetGroupEl !== lastHighlightedGroup) {
          if (lastHighlightedGroup) lastHighlightedGroup.classList.remove('drop-target');
          if (targetGroupEl && targetGroupEl.dataset.groupId !== tab.groupId) {
            targetGroupEl.classList.add('drop-target');
            lastHighlightedGroup = targetGroupEl;
          } else {
            lastHighlightedGroup = null;
          }
        }
      }
    };

    // Use capture phase so xterm.js stopPropagation on its canvas can't swallow the mouseup
    const OPTS = { capture: true };

    const onUp = async (ev) => {
      document.removeEventListener('mousemove', onMove, OPTS);
      document.removeEventListener('mouseup', onUp, OPTS);
      if (ghost) { ghost.remove(); ghost = null; }
      // Clear any group highlight
      if (lastHighlightedGroup) {
        lastHighlightedGroup.classList.remove('drop-target');
        lastHighlightedGroup = null;
      }
      if (tearOff) {
        ev.stopPropagation();
        ev.preventDefault();
        // A serial tab is held by serialId, not ptyId, and nothing on this path
        // hands the port over: the new window would re-connect with an undefined
        // port while detachTab disposed the tab without closing the old one,
        // leaving the port OS-locked until app quit. Refuse instead.
        if (tab.isSerial) return;
        // Serialize the terminal buffer so the new window can replay history.
        // SerializeAddon preserves ANSI colors/styles — requires the addon to be loaded.
        let serializedBuffer = '';
        try {
          const serializeAddon = new SerializeAddon.SerializeAddon();
          tab.term.loadAddon(serializeAddon);
          serializedBuffer = serializeAddon.serialize();
          serializeAddon.dispose();
        } catch { /* addon not available — new window starts blank */ }

        // Pass the live ptyId so the new window can adopt the existing PTY
        // instead of reconnecting. For local tabs with no profile, use a minimal one.
        const profile = tab.connectionProfile || { protocol: 'local', name: tab.name || 'Terminal' };
        const tearOffData = {
          _tearOff: true,
          ptyId: tab.ptyId,
          protocol: tab.protocol,
          name: tab.name,
          connectionProfile: profile,
          serializedBuffer,
        };
        await window.terminalAPI.openNewWindow(tearOffData);
        // Detach without killing the PTY — the new window will adopt it
        detachTab(tab.id);
      } else if (dragging) {
        // Handle tab reorder / group reassignment on drop
        const dropEl = document.elementFromPoint(ev.clientX, ev.clientY);
        const targetTabEl  = dropEl?.closest('.tab');
        const targetGroupEl = dropEl?.closest('.tab-group');

        if (targetGroupEl) {
          const targetGroupId = targetGroupEl.dataset.groupId;
          if (!targetGroupId) return;

          // Auto-expand target group if collapsed
          if (state.collapsedGroups[targetGroupId]) {
            delete state.collapsedGroups[targetGroupId];
          }

          // Move tab to target group (cross-group or same-group)
          tab.groupId = targetGroupId;

          if (targetTabEl) {
            const targetTabId = parseInt(targetTabEl.dataset.tabId);
            const targetTab   = state.tabs.find(t => t.id === targetTabId);

            if (targetTab && targetTab.id !== tab.id) {
              // Insert before or after target tab based on drop x position
              const rect = targetTabEl.getBoundingClientRect();
              const insertBefore = ev.clientX < rect.left + rect.width / 2;

              // Rebuild displayOrder for the target group (excluding the dragged tab)
              const siblings = state.tabs
                .filter(t => t.groupId === targetGroupId && t.id !== tab.id)
                .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));

              const targetIdx = siblings.findIndex(t => t.id === targetTabId);
              const insertIdx = insertBefore ? targetIdx : targetIdx + 1;
              siblings.splice(Math.max(0, insertIdx), 0, tab);
              siblings.forEach((t, idx) => { t.displayOrder = idx; });
            }
          } else {
            // Dropped on empty group space → append to end
            const tabsInGroup = state.tabs
              .filter(t => t.groupId === targetGroupId && t.id !== tab.id);
            tab.displayOrder = tabsInGroup.length;
          }

          renderTabBar();
          try { window.terminalAPI.saveSessionSync(buildSessionData()); } catch { /* non-critical */ }
        }
      }
    };

    document.addEventListener('mousemove', onMove, OPTS);
    document.addEventListener('mouseup', onUp, OPTS);
  });

  tabEl.appendChild(protocolBadge);
  tabEl.appendChild(titleSpan);
  tabEl.appendChild(closeBtn);
  (parentEl || dom.tabsContainer).appendChild(tabEl);
}

function activateTab(tabId) {
  state.activeTabId = tabId;
  const tab = state.tabs.find(t => t.id === tabId);

  
  if (tab && tab.groupId && state.collapsedGroups[tab.groupId]) {
    delete state.collapsedGroups[tab.groupId];
    renderTabBar();  // Re-render to show expanded group
  }

  document.querySelectorAll('.tab').forEach((el) => {
    const isActive = parseInt(el.dataset.tabId) === tabId;
    el.classList.toggle('active', isActive);
    // Ensure active tab is visible in the scroll container
    if (isActive) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });

  state.tabs.forEach((tab) => {
    tab.pane.classList.toggle('active', tab.id === tabId);
    if (tab.id === tabId) {
      // rAF lets the browser apply the visibility change and settle layout
      // before FitAddon measures. This keeps cols accurate when switching tabs.
      requestAnimationFrame(() => {
        tab.fitAddon.fit();
        // Push updated dimensions to the PTY so the shell redraws correctly
        if (tab.ptyId) {
          window.terminalAPI.resizeTerminal(tab.ptyId, tab.term.cols, tab.term.rows);
        }
        tab.term.focus();
      });
    }
  });
}


function toggleGroupCollapsed(groupId) {
  const group = state.groups.find(g => g.id === groupId);
  if (!group) return;

  if (state.collapsedGroups[groupId]) {
    delete state.collapsedGroups[groupId];
  } else {
    state.collapsedGroups[groupId] = true;
  }

  renderTabBar();
  try { window.terminalAPI.saveSessionSync(buildSessionData()); } catch { /* non-critical */ }
}

function closeTab(tabId) {
  const index = state.tabs.findIndex((t) => t.id === tabId);
  if (index === -1) return;

  const tab = state.tabs[index];

  if (tab.logId) {
    window.terminalAPI.logStop(tab.logId);
    tab.logId = null;
  }
  if (tab._cwdEnterListener) {
    tab._cwdEnterListener.dispose();
    tab._cwdEnterListener = null;
  }
  tab._cwdPollStopped = true;
  if (tab.isSerial && tab.serialId) {
    window.terminalAPI.serialClose(tab.serialId);
  } else if (tab.ptyId) {
    window.terminalAPI.killTerminal(tab.ptyId);
  }

  if (tab.resizeObserver) {
    tab.resizeObserver.disconnect();
  }
  tab.term.dispose();
  tab.pane.remove();

  const tabEl = document.querySelector(`.tab[data-tab-id="${tabId}"]`);
  if (tabEl) tabEl.remove();

  state.tabs.splice(index, 1);

  if (state.activeTabId === tabId) {
    if (state.tabs.length > 0) {
      const newIndex = Math.min(index, state.tabs.length - 1);
      activateTab(state.tabs[newIndex].id);
    } else {
      state.activeTabId = null;
      showEmptyState();
    }
  }
}

function detachTab(tabId) {
  const index = state.tabs.findIndex((t) => t.id === tabId);
  if (index === -1) return;
  const tab = state.tabs[index];

  if (tab.logId) {
    window.terminalAPI.logStop(tab.logId);
    tab.logId = null;
  }
  // Hand the PTY back to main BEFORE tearing the tab down. Main holds its
  // output until the new window adopts it; otherwise everything the PTY emits
  // in that gap is delivered here, to a tab that no longer exists, and lost.
  // A full-screen app (screen/tmux/vim) only sends deltas and never resends
  // them, so one lost chunk freezes the new window on a stale frame.
  if (tab.ptyId) window.terminalAPI.releaseTerminal(tab.ptyId);
  // Clear ptyId so no more input is sent, but do NOT kill — new window adopts it
  tab.ptyId = null;

  if (tab.resizeObserver) {
    tab.resizeObserver.disconnect();
  }
  tab.term.dispose();
  tab.pane.remove();

  const tabEl = document.querySelector(`.tab[data-tab-id="${tabId}"]`);
  if (tabEl) tabEl.remove();

  state.tabs.splice(index, 1);

  if (state.activeTabId === tabId) {
    if (state.tabs.length > 0) {
      const newIndex = Math.min(index, state.tabs.length - 1);
      activateTab(state.tabs[newIndex].id);
    } else {
      state.activeTabId = null;
      showEmptyState();
    }
  }
}

function showEmptyState() {
  const existing = dom.terminalContainer.querySelector('.empty-state');
  if (existing) return;

  const emptyState = document.createElement('div');
  emptyState.className = 'empty-state';
  emptyState.innerHTML = `
    <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
      <polyline points="4 17 10 11 4 5"></polyline>
      <line x1="12" y1="19" x2="20" y2="19"></line>
    </svg>
    <h3>No terminals open</h3>
    <p>Press <span class="shortcut">\u2318 T</span> for a new terminal<br>
    Press <span class="shortcut">\u2318 K</span> to open the Connection Manager<br>
    Double-click a host in the sidebar to connect</p>
  `;
  dom.terminalContainer.appendChild(emptyState);
}

function removeEmptyState() {
  const existing = dom.terminalContainer.querySelector('.empty-state');
  if (existing) existing.remove();
}

// ===== Session Persistence =====

const SESSION_MAX_SCROLLBACK = 300; // lines per tab saved to session

function captureScrollback(term) {
  const buf = term.buffer.active;
  const total = buf.length;
  const start = Math.max(0, total - SESSION_MAX_SCROLLBACK);
  const lines = [];
  for (let i = start; i < total; i++) {
    const line = buf.getLine(i);
    if (line) lines.push(line.translateToString(false));
  }
  // Trim trailing blank lines
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
  return lines;
}

function buildSessionData() {
  const tabs = state.tabs
    .filter(t => !t.isSerial) // serial ports change, don't persist
    .map(t => ({
      protocol:          t.protocol || 'local',
      name:              t.name,
      groupId:           t.groupId,  // NEW
      connectionProfileId: t.connectionProfile?.id || null,
      scrollback:        captureScrollback(t.term),
      // Full path for restore: OSC 7 remote cwd (SSH) or local cwd poller result.
      // `_lastCwd` is basename-only — never use it for restoration.
      cwd:               t._remoteCwd || t._cwdPath || null,
    }));
  return {
    savedAt: new Date().toISOString(),
    activeTabId: state.activeTabId,
    groups: state.groups,  // NEW
    tabs,
  };
}

// POSIX shell quote: wraps in single quotes, escapes embedded single quotes.
// Safe for any filesystem path (spaces, `$`, `"`, `;`, etc.).
function shellQuote(s) {
  // Wrap in single quotes; escape embedded single quotes as '\''
  const escaped = String(s).split('\'').join('\'\\\'\'');
  return '\'' + escaped + '\'';
}

// Inject the OSC 7 cwd reporter into an SSH tab's shell.
//
// Must work on: bash, zsh, ash (busybox/dropbear), dash, ksh.
// PROMPT_COMMAND alone is bash-only, so we ALSO override `cd` with a wrapper
// function — which works on every POSIX shell.
//
// ── Why prompt-detection (not a timer) ─────────────────────────────
// A fixed setTimeout(1500) is brittle: slow devices (embedded routers) may
// still be printing MOTD / finishing login when the timer fires → the
// `stty -echo` never reaches an idle shell → the injection gets echoed
// verbatim into the terminal AND lands in history.
// Instead we watch the PTY output stream (`onTerminalData` dispatcher) and
// fire only when the shell has drawn a prompt AND the password auto-type
// flow has completed.
//
// ── Hiding the injection ───────────────────────────────────────────
// Two phases, BOTH leading-space so `HISTCONTROL=ignorespace` /
// `HIST_IGNORE_SPACE` skips them from history on bash/zsh:
//   1. ` _PT_STTY=$(stty -g); stty -echo` → save full terminal state, disable echo
//   2. ` <setup>` → invisible (no echo), ends with:
//        • `stty "$_PT_STTY"` to restore EXACT terminal state (preserves ctrl+r /
//          readline ICANON flags); falls back to `stty echo` on busybox ash
//        • `printf '\e[2F\e[0J'` to wipe the visible phase-1 line
//
// Safe to call multiple times — `_oscInjected` guards against double-inject.
// Callers that want to force re-injection (reconnect) MUST clear
// `_oscInjected`, `_oscWatchBuf`, and `_oscDebounceTimer` first.
function injectOscCwdReporter(tab) {
  // Just arm the watcher — the actual send happens from onTerminalData once a
  // prompt is detected. See fireOscInjection() below.
  tab._oscWatchBuf = '';
  tab._oscDebounceTimer = null;
  // Reset input-gate state (matters on reconnect re-arm): never leave input
  // held or the gate stuck on from a prior session.
  tab._oscInjecting = false;
  tab._oscHeldInput = '';
  clearTimeout(tab._oscSafetyTimer);
  tab._oscSafetyTimer = null;
}

// Called from onTerminalData when a shell prompt is detected and idle.
function fireOscInjection(tab) {
  if (!tab.ptyId || tab._oscInjected) return;
  tab._oscInjected = true;
  tab._oscWatchBuf = '';
  clearTimeout(tab._oscDebounceTimer);
  tab._oscDebounceTimer = null;

  // Gate user input for the duration of the injection so keystrokes/pastes
  // can't interleave with the echo-off setup line. term.onData buffers into
  // _oscHeldInput while _oscInjecting is true; finishInjection() flushes it.
  tab._oscInjecting = true;
  tab._oscHeldInput = '';
  const finishInjection = () => {
    if (!tab._oscInjecting) return;         // idempotent
    tab._oscInjecting = false;
    clearTimeout(tab._oscSafetyTimer);
    tab._oscSafetyTimer = null;
    const held = tab._oscHeldInput || '';
    tab._oscHeldInput = '';
    if (held && tab.ptyId) window.terminalAPI.sendInput(tab.ptyId, held);
  };
  // Hard safety: NEVER hold input longer than 2s (a permanently-held buffer
  // would itself be a hang). This fires even if phase 2 is skipped.
  tab._oscSafetyTimer = setTimeout(finishInjection, 2000);

  // Phase 1: save full terminal state then disable echo (leading space → history skip).
  // Using `stty -g` captures ALL terminal flags (including readline/ICANON settings
  // that ctrl+r depends on). We restore the exact saved state in phase 2 instead of
  // blindly re-enabling only ECHO — which would leave other flags in a broken state.
  window.terminalAPI.sendInput(tab.ptyId, ' _PT_STTY=$(stty -g 2>/dev/null); stty -echo 2>/dev/null\r');

  // Phase 2 must not be written until the shell has actually consumed phase 1.
  // A fixed delay is wrong on slow links (jump host → embedded device): the two
  // lines then sit in the tty input buffer together and interleave, producing a
  // mangled command and a visible `syntax error`. So wait for the shell to draw
  // its next prompt (echo state does not affect the shell's own output), with a
  // generous fallback if no prompt is recognised.
  tab._oscFinish = finishInjection;
  tab._oscPhase2Pending = true;
  tab._oscPhase2Buf = '';
  clearTimeout(tab._oscPhase2Timer);
  tab._oscPhase2Timer = setTimeout(() => sendOscPhase2(tab), 1500);
}

// Write the OSC 7 setup line. Idempotent — whichever of the prompt-watcher or
// the fallback timer fires first wins.
function sendOscPhase2(tab) {
  if (!tab._oscPhase2Pending) return;
  tab._oscPhase2Pending = false;
  clearTimeout(tab._oscPhase2Timer);
  tab._oscPhase2Timer = null;
  const finishInjection = tab._oscFinish || (() => {});
  if (!tab.ptyId) { finishInjection(); return; }
  {
    const setup =
      // NO leading Ctrl-U here: it is a tty line-kill, so if phase 1 were still
      // unconsumed it would destroy it mid-line and corrupt this command. The
      // input gate already keeps user keystrokes out of the way.
      ' _pt_cwd(){ printf \'\\033]7;file://%s%s\\033\\\\\' ' +
      '"${HOSTNAME:-$(hostname 2>/dev/null)}" "$PWD"; };' +
      'cd(){ command cd "$@" && _pt_cwd; };' +
      '_pt_cwd;' +
      'export PROMPT_COMMAND="_pt_cwd; ${PROMPT_COMMAND:-:}";' +
      // Restore exact terminal state saved in phase 1.
      // ${_PT_STTY:-echo}: if stty -g succeeded, pass the saved state blob;
      // if stty -g wasn't available (busybox ash), _PT_STTY is empty so this
      // falls back to the single word "echo" — i.e. `stty echo` — which at
      // minimum re-enables the ECHO flag. `|| stty sane` is a last-resort so
      // echo is ALWAYS restored even if the saved blob is rejected.
      'stty "${_PT_STTY:-echo}" 2>/dev/null || stty sane 2>/dev/null;' +
      'unset _PT_STTY;' +
      // Erase the visible phase-1 line and redraw prompt on that row
      'printf \'\\033[2F\\033[0J\'' +
      '\r';
    window.terminalAPI.sendInput(tab.ptyId, setup);
    // Release the input gate shortly after phase 2 lands, then flush held input.
    setTimeout(finishInjection, 150);
  }
}

// Watch PTY output for a shell prompt (SSH tabs only). Called from
// onTerminalData for every chunk. Fires injection once the output stream
// goes quiet at a prompt (debounced 400ms).
function maybeFireOscInjection(tab, data) {
  if (tab.protocol !== 'ssh') return;
  // Phase 1 has been sent and we are waiting for the shell to be ready for
  // phase 2. The shell still prints its prompt with echo off, so a prompt in
  // the output stream is our signal that phase 1 was consumed.
  if (tab._oscPhase2Pending) {
    tab._oscPhase2Buf = ((tab._oscPhase2Buf || '') + data).slice(-256);
    // eslint-disable-next-line no-control-regex
    const clean2 = tab._oscPhase2Buf.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '');
    if (/[#$>%]\s*$/.test(clean2)) sendOscPhase2(tab);
    return;
  }
  if (tab._oscInjected) return;
  if (tab._oscWatchBuf === undefined) return; // injection not armed yet

  tab._oscWatchBuf = (tab._oscWatchBuf + data).slice(-512);

  // Strip ANSI escape sequences before matching (some shells draw colored
  // prompts with trailing reset codes that hide the `#`/`$` at buffer end).
  // eslint-disable-next-line no-control-regex
  const clean = tab._oscWatchBuf.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '').replace(/\x1b\][^\x07]*\x07/g, '');

  // Prompt at end of buffer: #, $, >, % followed by optional whitespace.
  // Password prompts end in `:` — excluded naturally.
  const atPrompt = /[#$>%]\s*$/.test(clean);

  // An interactive prompt means authentication is over: password prompts end in
  // ':' and can never match this regex. Anything main still has queued was
  // answered out-of-band — on macOS/Linux sshpass answers the jump hop inside
  // the ProxyCommand's own PTY, so that prompt never reaches us at all. Tell
  // main to disarm, so a stored password can never be typed into this shell.
  // Staying "pending" is what broke drag-drop: the gate below then returned on
  // every chunk for the life of the tab, the cwd reporter was never injected,
  // _remoteCwd stayed null and uploads fell back to the remote home.
  if (atPrompt && tab._authPending) {
    tab._authPending = false;
    window.terminalAPI.endAuth(tab.ptyId);
  }

  // Main may still type a password → keep waiting, we're not at shell yet
  if (tab._authPending) return;   // still authenticating

  if (atPrompt) {
    clearTimeout(tab._oscDebounceTimer);
    // 400ms of quiet after the prompt → shell is idle → safe to inject
    tab._oscDebounceTimer = setTimeout(() => fireOscInjection(tab), 400);
  } else {
    clearTimeout(tab._oscDebounceTimer);
    tab._oscDebounceTimer = null;
  }
}

// Restore the working directory of a tab by injecting `cd <path>`.
//   • Leading space → skipped by HISTCONTROL=ignorespace / HIST_IGNORE_SPACE
//   • For SSH tabs, wait long enough for the OSC 7 auto-inject to finish
//     (1500ms + 300ms phase-2) so `cd` uses the overridden `cd()` that emits OSC 7.
//   • Pre-seeds `_cwdPath` / `_remoteCwd` so drag-drop works before shell responds.
function scheduleCwdRestore(tab, savedCwd, protocol) {
  if (!savedCwd || !tab) return;
  // Guard against legacy session files that stored only a basename
  // (pre-2026-04-23, `_lastCwd` was saved — basename-only, not absolute).
  // `cd packaging` from $HOME fails; better to skip than mislead.
  if (!String(savedCwd).startsWith('/')) return;
  // Guard: only fire once per tab session (handles reconnect edge cases)
  if (tab._cwdRestoreFired) return;
  tab._cwdRestoreFired = true;

  if (protocol === 'local') {
    tab._cwdPath = savedCwd;

    // Cancel the 600ms proactive CWD probe. It fires BEFORE the `cd` command
    // completes and reads the home dir → overwrites the saved tab name with the
    // wrong directory. We replace it with a single post-cd check below.
    clearTimeout(tab._cwdProbeTimer);
  } else {
    tab._remoteCwd = savedCwd;
  }
  // SSH delay: 2800ms gives OSC injection (phase 1 ~1900ms + phase 2 300ms = ~2200ms)
  // enough time to finish before we send the cd, avoiding a race where
  // the phase-2 terminal erase (`\033[2F\033[0J`) wipes or duplicates the cd line.
  const delay = protocol === 'local' ? 500 : 2800;
  setTimeout(() => {
    if (!tab.ptyId) return;
    window.terminalAPI.sendInput(tab.ptyId, ` cd ${shellQuote(savedCwd)}\r`);

    // After the cd, fire one CWD check to update the tab name to the restored
    // directory. 1000ms gives the shell time to process the cd command.
    if (protocol === 'local' && tab._checkCwd) {
      setTimeout(tab._checkCwd, 1000);
    }
  }, delay);
}

function writeScrollbackHistory(tab, lines) {
  if (!lines || lines.length === 0) return;
  tab.term.writeln('\x1b[2m╔════════════ restored history ════════════╗\x1b[0m');
  for (const line of lines) {
    tab.term.writeln('\x1b[2m' + line + '\x1b[0m');
  }
  tab.term.writeln('\x1b[2m╚══════════════════════════════════════════╝\x1b[0m');
  tab.term.writeln('');
}

async function restoreSession() {
  let session;
  try { session = await window.terminalAPI.loadSession(); } catch { session = null; }
  if (!session || !Array.isArray(session.tabs) || session.tabs.length === 0) {
    showEmptyState();
    return;
  }

  removeEmptyState();

  
  if (!session.groups) {
    const protocols = new Set(session.tabs.map(t => t.protocol || 'local'));
    session.groups = getDefaultGroupsForProtocols([...protocols]);
  }
  state.groups = session.groups;

  
  for (const saved of session.tabs) {
    if (!saved.groupId) {
      saved.groupId = deriveGroupId(saved.protocol || 'local', null);
    }
  }

  let lastTabId = null;

  for (const saved of session.tabs) {
    try {
      const profile = saved.connectionProfileId
        ? state.profiles.find(p => p.id === saved.connectionProfileId) || null
        : null;

      if (saved.protocol === 'local') {
        // Local terminal: spawn the shell directly in the saved cwd so it starts
        // there from birth — no `cd` command needed, no timing race.
        await createTab({ protocol: 'local', name: saved.name || 'Terminal', cwd: saved.cwd || null });
        const tab = state.tabs[state.tabs.length - 1];
        // Pre-seed the tracked paths so the first CWD probe / drag-drop reflect the real dir.
        if (saved.cwd) {
          tab._cwdPath = saved.cwd;
          const dirName = saved.cwd.split('/').filter(Boolean).pop() || '/';
          tab._lastCwd = dirName;
          tab.name = dirName;
          const tabEl = document.querySelector(`.tab[data-tab-id="${tab.id}"]`);
          if (tabEl) {
            const titleEl = tabEl.querySelector('.tab-title');
            if (titleEl) titleEl.textContent = dirName;
          }
        }
        writeScrollbackHistory(tab, saved.scrollback);
        lastTabId = tab.id;

      } else if (profile) {
        // SSH/Telnet/FTP: resolve pemText → temp pemFile (same as quickConnect)
        const connectionProfile = { ...profile };
        if (connectionProfile.pemText && !connectionProfile.pemFile) {
          connectionProfile.pemFile = await window.terminalAPI.saveTempKey(connectionProfile.pemText);
        }
        await createTab({
          protocol:          saved.protocol,
          name:              saved.name,
          host:              connectionProfile.host,
          connectionProfile,
        });
        const tab = state.tabs[state.tabs.length - 1];
        writeScrollbackHistory(tab, saved.scrollback);
        scheduleCwdRestore(tab, saved.cwd, saved.protocol);
        lastTabId = tab.id;
      }
    } catch (e) {
      try { window.terminalAPI.logRendererError(`[session] failed to restore tab: ${e?.message}`); } catch {}
    }
  }

  // Re-activate the previously active tab
  const target = state.tabs.find(t => t.name === session.tabs.find((s, i) =>
    state.tabs[i]?.id === state.activeTabId)?.name) || state.tabs[0];
  if (target) activateTab(target.id);
}

// ===== Add Selection as Action (mini-dialog) =====

function showAddSelectionAsActionDialog(x, y, script, tab) {
  document.querySelector('.add-action-dialog')?.remove();

  const dlg = document.createElement('div');
  dlg.className = 'add-action-dialog';
  dlg.innerHTML = `
    <div class="add-action-dialog-title">Save as Action</div>
    <input type="text" class="add-action-name-input" maxlength="20"
      placeholder="Action name (max 20 chars)" autocomplete="off">
    <textarea class="add-action-script-preview" rows="3" readonly></textarea>
    <div class="add-action-dialog-btns">
      <button class="btn btn-secondary btn-sm add-action-cancel">Cancel</button>
      <button class="btn btn-primary btn-sm add-action-save">Save</button>
    </div>
  `;
  dlg.querySelector('.add-action-script-preview').value = script;

  // Position — keep inside viewport
  const dlgW = 260, dlgH = 160;
  dlg.style.left = `${Math.min(x, window.innerWidth  - dlgW - 10)}px`;
  dlg.style.top  = `${Math.min(y, window.innerHeight - dlgH - 10)}px`;
  document.body.appendChild(dlg);

  const nameInput = dlg.querySelector('.add-action-name-input');
  nameInput.focus();

  const close = () => dlg.remove();

  dlg.querySelector('.add-action-cancel').addEventListener('click', close);

  dlg.querySelector('.add-action-save').addEventListener('click', () => {
    const name = nameInput.value.trim().slice(0, 20);
    if (!name) { nameInput.focus(); return; }

    // Add action directly to this tab's connectionProfile
    if (!Array.isArray(tab.connectionProfile.actions)) {
      tab.connectionProfile.actions = [];
    }
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    tab.connectionProfile.actions.push({ id, name, script });

    // Persist: update matching profile in state.profiles and save to disk
    const profileIdx = state.profiles.findIndex(p => p.id === tab.connectionProfile.id);
    if (profileIdx !== -1) {
      state.profiles[profileIdx] = { ...tab.connectionProfile };
      saveAllProfiles();
    }

    close();
  });

  // Close on Escape
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'Enter')  dlg.querySelector('.add-action-save').click();
  });

  // Close when clicking outside
  const onOutside = (e) => {
    if (!dlg.contains(e.target)) { close(); document.removeEventListener('mousedown', onOutside); }
  };
  setTimeout(() => document.addEventListener('mousedown', onOutside), 0);
}

// ===== Serial Output Filter =====

/**
 * Write incoming serial data through the active line filter.
 * Only lines matching tab.filterPattern are forwarded to xterm.
 * Buffers incomplete lines across IPC data chunks.
 */
function writeSerialFiltered(tab, data) {
  tab.filterLineBuffer += data;
  const lines = tab.filterLineBuffer.split('\n');
  tab.filterLineBuffer = lines.pop(); // hold back the last incomplete chunk

  for (const line of lines) {
    tab.filterTotalCount++;
    if (serialLineMatchesFilter(line, tab)) {
      tab.filterMatchCount++;
      tab.term.write(line + '\n');
    }
  }
  updateSerialFilterStats(tab);
}

/** Test one complete line against the tab's filter (text or regex). */
function serialLineMatchesFilter(line, tab) {
  // Strip ANSI escape codes before matching so colour sequences don't interfere
  const plain = line.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '').replace(/\r/g, '');
  if (tab.filterIsRegex) {
    if (!tab._filterRegex) return true; // invalid regex → show all
    return tab._filterRegex.test(plain);
  }
  return plain.toLowerCase().includes(tab.filterPattern.toLowerCase());
}

/** Update the "12/50" matched/total counter in the filter bar. */
function updateSerialFilterStats(tab) {
  const el = tab.filterBar?.querySelector('.filter-stats');
  if (el) el.textContent = `${tab.filterMatchCount}/${tab.filterTotalCount}`;
}

/** Show the filter bar and focus the input for a serial tab. */
function enableSerialFilter(tab) {
  if (!tab.isSerial || !tab.filterBar) return;
  tab.filterActive     = true;
  tab.filterLineBuffer = '';
  tab.filterMatchCount = 0;
  tab.filterTotalCount = 0;
  tab._filterRegex     = null;
  tab.filterBar.classList.remove('hidden');
  requestAnimationFrame(() => {
    tab.fitAddon.fit();
    tab.filterBar.querySelector('.filter-input').focus();
  });
}

/** Hide the filter bar and restore full terminal height. */
function disableSerialFilter(tab) {
  if (!tab.filterBar) return;
  tab.filterActive     = false;
  tab.filterPattern    = '';
  tab.filterLineBuffer = '';
  tab._filterRegex     = null;
  const bar = tab.filterBar;
  bar.classList.add('hidden');
  bar.querySelector('.filter-input').value = '';
  bar.querySelector('.filter-input').classList.remove('invalid');
  bar.querySelector('.filter-stats').textContent = '';
  bar.querySelector('.filter-regex-btn').classList.remove('active');
  requestAnimationFrame(() => {
    tab.fitAddon.fit();
    tab.term.focus();
  });
}

// ===== Tab Context Menu =====

function showTabContextMenu(x, y, targetTab) {
  document.querySelector('.tab-context-menu')?.remove();

  // Ordered list of all visible tabs (preserves display order)
  const allTabs  = state.tabs;
  const idx      = allTabs.findIndex(t => t.id === targetTab.id);
  const hasLeft  = idx > 0;
  const hasRight = idx < allTabs.length - 1;
  const hasOthers = allTabs.length > 1;

  const menu = document.createElement('div');
  menu.className = 'tab-context-menu';
  menu.innerHTML = `
    <button class="tcm-close-tab">
      Close Tab
    </button>
    <div class="tcm-divider"></div>
    <button class="tcm-close-left"  ${hasLeft   ? '' : 'disabled'}>Close Tabs to the Left</button>
    <button class="tcm-close-right" ${hasRight  ? '' : 'disabled'}>Close Tabs to the Right</button>
    <div class="tcm-divider"></div>
    <button class="tcm-close-others" ${hasOthers ? '' : 'disabled'}>Close Other Tabs</button>
    <button class="tcm-close-all">Close All Tabs</button>
  `;

  // Position — keep menu inside viewport
  document.body.appendChild(menu);
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  const vw = window.innerWidth,  vh = window.innerHeight;
  menu.style.left = `${Math.min(x, vw - mw - 8)}px`;
  menu.style.top  = `${Math.min(y, vh - mh - 8)}px`;

  const dismiss = () => menu.remove();

  menu.querySelector('.tcm-close-tab').addEventListener('click', () => {
    dismiss();
    closeTab(targetTab.id);
  });

  menu.querySelector('.tcm-close-left').addEventListener('click', () => {
    dismiss();
    if (!hasLeft) return;
    // Close all tabs with a lower index — iterate copy to avoid mutation issues
    allTabs.slice(0, idx).forEach(t => closeTab(t.id));
  });

  menu.querySelector('.tcm-close-right').addEventListener('click', () => {
    dismiss();
    if (!hasRight) return;
    allTabs.slice(idx + 1).forEach(t => closeTab(t.id));
  });

  menu.querySelector('.tcm-close-others').addEventListener('click', () => {
    dismiss();
    allTabs.filter(t => t.id !== targetTab.id).forEach(t => closeTab(t.id));
  });

  menu.querySelector('.tcm-close-all').addEventListener('click', () => {
    dismiss();
    [...allTabs].forEach(t => closeTab(t.id));
  });

  // Dismiss on outside click or Escape
  const onOutside = (e) => {
    if (!menu.contains(e.target)) { dismiss(); cleanup(); }
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { dismiss(); cleanup(); }
  };
  const cleanup = () => {
    document.removeEventListener('mousedown', onOutside);
    document.removeEventListener('keydown',   onKey);
  };
  // Defer so the triggering mousedown doesn't immediately dismiss
  setTimeout(() => {
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown',   onKey);
  }, 0);
}

// ===== Terminal Context Menu =====

function showTerminalContextMenu(x, y, term, tab) {
  document.querySelector('.terminal-context-menu')?.remove();

  const hasSel = term.hasSelection();
  const isLogging = !!tab.logId;
  const actions = (tab.connectionProfile && Array.isArray(tab.connectionProfile.actions))
    ? tab.connectionProfile.actions
    : [];
  const hasActions = actions.length > 0;
  const canAddAsAction = hasSel && !!(tab.connectionProfile?.id);

  const menu = document.createElement('div');
  menu.className = 'terminal-context-menu';
  menu.innerHTML = `
    <button class="ctx-copy" ${hasSel ? '' : 'disabled'}>
      Copy <span class="ctx-shortcut">⌘C</span>
    </button>
    <button class="ctx-paste">
      Paste <span class="ctx-shortcut">⌘V</span>
    </button>
    ${canAddAsAction ? '<button class="ctx-add-as-action">Add as Action…</button>' : ''}
    ${hasActions ? '<button class="ctx-actions-trigger">Actions</button>' : ''}
    <div class="ctx-divider"></div>
    <button class="ctx-log-start" ${isLogging ? 'disabled' : ''}>
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
        <circle cx="12" cy="12" r="6" fill="${isLogging ? 'none' : 'currentColor'}"></circle>
      </svg>
      Start Logging
    </button>
    <button class="ctx-log-stop" ${isLogging ? '' : 'disabled'}>
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
        <rect x="5" y="5" width="14" height="14" rx="1"></rect>
      </svg>
      Stop Logging
    </button>
    ${tab.isSerial ? `
    <div class="ctx-divider"></div>
    <button class="ctx-filter-toggle">
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
        <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>
      </svg>
      ${tab.filterActive ? 'Disable Filter' : 'Filter Output…'}
    </button>
    ` : ''}
  `;

  const sendText = (text) => {
    if (!text) return;
    if (tab.isSerial && tab.serialId) {
      window.terminalAPI.serialWrite(tab.serialId, text);
    } else if (tab.ptyId) {
      // Use term.paste() so bracketed paste mode wraps multi-line content
      // correctly, preventing garbled output in shells and python -c invocations.
      term.paste(text);
    }
    // Return focus to terminal so keyboard input works immediately after action/paste
    term.focus();
  };

  menu.querySelector('.ctx-copy').addEventListener('click', () => {
    if (term.hasSelection()) navigator.clipboard.writeText(term.getSelection()).catch(() => {});
    menu.remove();
    term.focus();
  });
  menu.querySelector('.ctx-paste').addEventListener('click', () => {
    navigator.clipboard.readText().then(sendText).catch(() => {});
    menu.remove();
    // sendText() already calls term.focus() after the async readText resolves
  });

  if (canAddAsAction) {
    const selection = term.getSelection();
    menu.querySelector('.ctx-add-as-action').addEventListener('click', () => {
      menu.remove();
      showAddSelectionAsActionDialog(x, y, selection, tab);
    });
  }

  // Actions submenu
  if (hasActions) {
    const trigger = menu.querySelector('.ctx-actions-trigger');

    trigger.addEventListener('mouseenter', () => {
      // Remove any existing submenu
      menu.querySelector('.ctx-actions-submenu')?.remove();

      const sub = document.createElement('div');
      sub.className = 'ctx-actions-submenu';

      actions.forEach(action => {
        const btn = document.createElement('button');
        btn.className = 'ctx-actions-item';
        btn.textContent = action.name;
        btn.title = action.script; // tooltip shows full script
        btn.addEventListener('click', () => {
          menu.remove();
          sendText(action.script);
        });
        sub.appendChild(btn);
      });

      // Viewport-aware: flip left if submenu would overflow right edge
      trigger.appendChild(sub);
      const triggerRect = trigger.getBoundingClientRect();
      const subWidth = sub.offsetWidth || 200;
      if (triggerRect.right + subWidth > window.innerWidth) {
        sub.style.left  = 'auto';
        sub.style.right = '100%';
      }
    });

    trigger.addEventListener('mouseleave', (e) => {
      // Keep submenu open when mouse moves into it
      if (!trigger.contains(e.relatedTarget)) {
        menu.querySelector('.ctx-actions-submenu')?.remove();
      }
    });
  }

  menu.querySelector('.ctx-log-start').addEventListener('click', async () => {
    menu.remove();
    const result = await window.terminalAPI.logStart();
    term.focus();
    if (!result) return; // user cancelled
    tab.logId = result.logId;
    tab.logPath = result.filePath;
    showLogBadge(tab);
  });

  menu.querySelector('.ctx-log-stop').addEventListener('click', () => {
    menu.remove();
    if (!tab.logId) return;
    window.terminalAPI.logStop(tab.logId);
    tab.logId = null;
    tab.logPath = null;
    removeLogBadge(tab);
    term.focus();
  });

  // Filter toggle (serial tabs only)
  menu.querySelector('.ctx-filter-toggle')?.addEventListener('click', () => {
    menu.remove();
    tab.filterActive ? disableSerialFilter(tab) : enableSerialFilter(tab);
    term.focus();
  });

  // Position menu — keep it inside the viewport
  const menuWidth  = 160;
  const menuHeight = hasActions ? 160 : 130;
  menu.style.left = `${Math.min(x, window.innerWidth  - menuWidth)}px`;
  menu.style.top  = `${Math.min(y, window.innerHeight - menuHeight)}px`;
  document.body.appendChild(menu);

  setTimeout(() => document.addEventListener('click', () => {
    menu.remove();
    const activeTab = state.tabs.find(t => t.id === state.activeTabId);
    if (activeTab) activeTab.term.focus();
  }, { once: true }), 0);
}

function showLogBadge(tab) {
  removeLogBadge(tab);
  const badge = document.createElement('div');
  badge.className = 'log-active-badge';
  badge.title = `Logging to: ${tab.logPath}`;
  badge.innerHTML = `
    <span class="log-dot"></span>
    <span>REC</span>
  `;
  tab.pane.appendChild(badge);
}

function removeLogBadge(tab) {
  tab.pane?.querySelector('.log-active-badge')?.remove();
}

// ===== Terminal Exit Helper =====

async function reconnectTab(tab) {
  tab.term.write('\r\n\x1b[90m────────────── Reconnecting... ──────────────\x1b[0m\r\n');
  try {
    if (tab.isSerial) {
      const cp = tab.connectionProfile;
      const serialResult = await window.terminalAPI.serialConnect({
        profileId: cp.id,
        port:     cp.serialPort,
        baudRate: cp.baudRate,
        dataBits: cp.dataBits,
        stopBits: cp.stopBits,
        parity:   cp.parity,
        rtscts:   cp.flowControl === 'hardware',
        xon:      cp.flowControl === 'software',
      });
      tab.serialId = serialResult.id;

      // Re-attach serial listeners for the new connection
      const removeDataListener = window.terminalAPI.onSerialData(({ id, data }) => {
        if (id !== tab.serialId) return;
        tab.term.write(data);
        if (tab.logId) window.terminalAPI.logWrite(tab.logId, data);
      });
      const removeExitListener = window.terminalAPI.onSerialExit(({ id, error }) => {
        if (id !== tab.serialId) return;
        tab.term.write(`\r\n\x1b[31m[Serial port closed${error ? ': ' + error : ''}]\x1b[0m\r\n`);
        tab.serialId = null;
        if (typeof removeDataListener === 'function') removeDataListener();
        if (typeof removeExitListener === 'function') removeExitListener();
        showExitMessage(tab, null);
      });
    } else {
      let shellCommand = null, shellArgs = [], extraEnv = {}, cleanupFiles = [];
      if (tab.connectionProfile) {
        // Always re-write pasted PEM key before reconnect — file may have been
        // deleted by MCP bridge cleanup (both use the same hash-based path).
        if (tab.connectionProfile.pemText) {
          tab.connectionProfile.pemFile = await window.terminalAPI.saveTempKey(tab.connectionProfile.pemText);
        }
        const commandInfo = await window.terminalAPI.connect(tab.connectionProfile);
        shellCommand = commandInfo.command;
        shellArgs    = commandInfo.args;
        extraEnv     = commandInfo.env || {};
        cleanupFiles = commandInfo._cleanupFiles || [];
      }
      const ptyOptions = {
        cols: tab.term.cols,
        rows: tab.term.rows,
        cwd:  tab.connectionProfile?.cwd || null,
        connectionProfile: tab.connectionProfile || null,
        profileId: tab.connectionProfile ? tab.connectionProfile.id : null,
      };
      if (shellCommand) {
        ptyOptions.shell         = shellCommand;
        ptyOptions.args          = shellArgs;
        ptyOptions.env           = extraEnv;
        ptyOptions._cleanupFiles = cleanupFiles;
      }
      const result = await window.terminalAPI.createTerminal(ptyOptions);
      tab.ptyId = result.id;
      // Main re-arms password typing for the new PTY; wait for it again.
      tab._authPending = !!result.authPending;
      // Reset cwd-restore guard so reconnect can re-run it if needed
      tab._cwdRestoreFired = false;
      if (shellCommand && result.debugCmd) {
        tab.term.writeln(`\x1b[90m▶ ${result.debugCmd}\x1b[0m`);
      }

      // Reconnect spawned a fresh shell — the `cd()` override, `_pt_cwd`,
      // and PROMPT_COMMAND from the previous shell are gone. Clear state
      // and re-inject so drag-drop uploads continue to use the live cwd.
      // Without this, `_remoteCwd` keeps its pre-reconnect (or pre-seeded
      // from session restore) value — SCP uploads land in the wrong dir.
      if (tab.protocol === 'ssh') {
        tab._oscInjected = false;
        tab._remoteCwd   = null;
        clearTimeout(tab._oscDebounceTimer);
        tab._oscDebounceTimer = null;
        tab._oscWatchBuf = '';
        injectOscCwdReporter(tab);
      }
    }
  } catch (err) {
    tab.term.write(`\r\n\x1b[31m[Reconnect failed: ${err.message}]\x1b[0m\r\n`);
    showExitMessage(tab, null);
  }
}

function showExitMessage(tab, exitCode) {
  const codeStr = exitCode != null && exitCode !== 0 ? ` (code ${exitCode})` : '';
  const canReconnect = !!(tab.connectionProfile && tab.protocol !== 'local');

  // Cloudflare Access tab that failed → translate the raw output into an
  // actionable hint (MITM firewall / login-required / origin down).
  if (tab._cfHost && exitCode !== 0 && tab._cfTail) {
    const tail = tab._cfTail;
    Promise.resolve(window.terminalAPI.cloudflaredErrorHint(tail))
      .then((hint) => { if (hint) tab.term.write(`\r\n\x1b[33m⚠ ${hint}\x1b[0m\r\n`); })
      .catch(() => {});
  } else if (exitCode !== 0 && tab._cfTail) {
    // Any other failed SSH tab: translate the raw ssh error too. A bare
    // "CreateProcessW failed error:2" tells the user nothing about the cause.
    Promise.resolve(window.terminalAPI.sshErrorHint(tab._cfTail))
      .then((hint) => { if (hint) tab.term.write(`\r\n\x1b[33m⚠ ${hint}\x1b[0m\r\n`); })
      .catch(() => {});
  }

  if (canReconnect) {
    tab.term.write(
      `\r\n\x1b[90m[Process exited${codeStr}. Press R to reconnect or any key to close]\x1b[0m\r\n`
    );
    const listener = tab.term.onKey(({ domEvent }) => {
      listener.dispose();
      if (domEvent.key.toLowerCase() === 'r') {
        reconnectTab(tab);
      } else {
        closeTab(tab.id);
      }
    });
  } else {
    tab.term.write(
      `\r\n\x1b[90m[Process exited${codeStr}. Press any key to close]\x1b[0m\r\n`
    );
    tab.term.onKey(() => closeTab(tab.id));
  }
}

// Flush buffered data/exit events for a newly registered tab.
function flushPendingTerminalEvents(tab) {
  const { ptyId, term } = tab;
  const data = pendingTerminalData.get(ptyId);
  if (data) {
    data.forEach((chunk) => term.write(chunk));
    pendingTerminalData.delete(ptyId);
  }
  const exitInfo = pendingTerminalExit.get(ptyId);
  if (exitInfo) {
    pendingTerminalExit.delete(ptyId);
    showExitMessage(tab, exitInfo.exitCode);
  }
}

// ===== Terminal Data Listener =====

function setupTerminalListeners() {
  // Main finished (or stopped) typing saved passwords for this PTY.
  window.terminalAPI.onTerminalAuth(({ id }) => {
    const tab = state.tabs.find((t) => t.ptyId === id);
    if (tab) tab._authPending = false;
  });

  window.terminalAPI.onTerminalData(({ id, data }) => {
    const tab = state.tabs.find((t) => t.ptyId === id);
    if (tab) {
      // Saved passwords are typed by main (session-manager armPasswords), so
      // this renderer never holds one.

      // Detect shell prompt → trigger OSC 7 reporter injection (SSH tabs).
      // Replaces the old setTimeout(1500) which fired too early on slow
      // devices and left the injection text visible in the terminal.
      maybeFireOscInjection(tab, data);

      tab.term.write(data);
      // Rolling tail for every SSH tab → used to translate a failed connect
      // into an actionable hint when the process exits. Previously kept only
      // for Cloudflare tabs, so a plain SSH failure had no text to diagnose
      // and the user just saw the raw ssh error.
      if (tab.protocol === 'ssh') tab._cfTail = ((tab._cfTail || '') + data).slice(-4000);
      if (tab.logId) window.terminalAPI.logWrite(tab.logId, data);
    } else {
      // Process started before the tab was registered — buffer until flush
      if (!pendingTerminalData.has(id)) pendingTerminalData.set(id, []);
      pendingTerminalData.get(id).push(data);
    }
  });

  window.terminalAPI.onTerminalExit(({ id, exitCode }) => {
    const tab = state.tabs.find((t) => t.ptyId === id);
    if (tab) {
      showExitMessage(tab, exitCode);
    } else {
      pendingTerminalExit.set(id, { exitCode });
    }
  });

  // SCP drag-and-drop progress
  window.terminalAPI.onScpProgress(({ transferId, fileName, percent }) => {
    const tab = state.tabs.find(
      (t) => t.pane.dataset.transferId === String(transferId)
    );
    if (tab) {
      updateUploadProgress(tab.pane, percent);
    }
  });

  window.terminalAPI.onScpComplete(({ transferId, success, error }) => {
    const tab = state.tabs.find(
      (t) => t.pane.dataset.transferId === String(transferId)
    );
    if (tab) {
      advanceUploadQueue(tab, tab.pane, success, error);
    }
  });
}

// ===== Sidebar =====

function applySidebarCollapsed(collapsed) {
  state.sidebarCollapsed = collapsed;
  dom.hostsSidebar.classList.toggle('collapsed', collapsed);
  // Mirror the state on #main-area so the floating expand rail can show/hide
  if (dom.mainArea) dom.mainArea.classList.toggle('sidebar-collapsed', collapsed);
}

/**
 * Persist the collapsed flag without clobbering other settings: read the
 * current settings from disk, set the one field, write back.
 */
async function persistSidebarCollapsed(collapsed) {
  try {
    const s = await window.terminalAPI.loadSettings();
    s.sidebarCollapsed = collapsed;
    await window.terminalAPI.saveSettings(s);
  } catch (e) {
    try { window.terminalAPI.logRendererError(`persistSidebarCollapsed failed: ${e?.message || e}`); } catch {}
  }
}

// ===== Sidebar width (drag the divider) =====

const SIDEBAR_DEFAULT_WIDTH = 220;
const SIDEBAR_MIN_WIDTH = 160;
const SIDEBAR_MAX_WIDTH = 600;

/** A usable sidebar width in px: 160–600, at most 60% of the window; bad input → default. */
function clampSidebarWidth(px, windowWidth) {
  const n = Number(px);
  if (px == null || !Number.isFinite(n)) return SIDEBAR_DEFAULT_WIDTH;
  const max = Math.min(SIDEBAR_MAX_WIDTH, Math.floor(windowWidth * 0.6));
  return Math.round(Math.max(SIDEBAR_MIN_WIDTH, Math.min(n, max)));
}

function applySidebarWidth(px) {
  const width = clampSidebarWidth(px, window.innerWidth);
  dom.hostsSidebar.style.setProperty('--sidebar-width', `${width}px`);
  return width;
}

/** Read-modify-write, like persistSidebarCollapsed, so no other setting is clobbered. */
async function persistSidebarWidth(width) {
  try {
    const s = await window.terminalAPI.loadSettings();
    s.sidebarWidth = width;
    await window.terminalAPI.saveSettings(s);
  } catch (e) {
    try { window.terminalAPI.logRendererError(`persistSidebarWidth failed: ${e?.message || e}`); } catch {}
  }
}

/** Drag (or arrow keys on) the divider to resize; double-click resets to the default. */
function setupSidebarResizer() {
  const handle = document.getElementById('sidebar-resizer');
  if (!handle) return;
  let startX = 0; let startW = 0; let frame = 0;
  const current = () => Math.round(dom.hostsSidebar.getBoundingClientRect().width);
  // The window resize handler refits the active terminal; once per frame is plenty.
  const refit = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  };
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    startX = e.clientX;
    startW = current();
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add('sidebar-resizing');
    e.preventDefault();
  });
  handle.addEventListener('pointermove', (e) => {
    if (!handle.hasPointerCapture(e.pointerId)) return;
    applySidebarWidth(startW + e.clientX - startX);
    refit();
  });
  const end = (e) => {
    if (!handle.hasPointerCapture(e.pointerId)) return;
    handle.releasePointerCapture(e.pointerId);
    document.body.classList.remove('sidebar-resizing');
    persistSidebarWidth(current());
    refit();
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
  handle.addEventListener('dblclick', () => { persistSidebarWidth(applySidebarWidth(SIDEBAR_DEFAULT_WIDTH)); refit(); });
  handle.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
    if (!step) return;
    e.preventDefault();
    persistSidebarWidth(applySidebarWidth(current() + step));
    refit();
  });
}

function toggleSidebar() {
  applySidebarCollapsed(!state.sidebarCollapsed);
  persistSidebarCollapsed(state.sidebarCollapsed);

  // Refit active terminal after transition
  setTimeout(() => {
    const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
    if (activeTab) {
      activeTab.fitAddon.fit();
      window.terminalAPI.resizeTerminal(activeTab.ptyId, activeTab.term.cols, activeTab.term.rows);
    }
  }, 250);
}

function getAllTags() {
  const tagMap = new Map();
  state.profiles.forEach((p) => {
    (p.tags || []).forEach((t) => {
      tagMap.set(t.name, t.color);
    });
  });
  return Array.from(tagMap.entries()).map(([name, color]) => ({ name, color }));
}

function renderSidebarTagFilters() {
  const allTags = getAllTags();
  dom.sidebarTagFilters.innerHTML = '';

  if (allTags.length === 0) return;

  // "All" chip always first
  const allChip = document.createElement('span');
  allChip.className = 'sidebar-tag-chip' + (state.activeTagFilter === null ? ' active' : '');
  allChip.style.background = '#cdd6f418';
  allChip.style.color = '#cdd6f4';
  allChip.textContent = 'All';
  allChip.addEventListener('click', () => {
    state.activeTagFilter = null;
    renderSidebarTagFilters();
    renderSidebarHosts();
  });
  dom.sidebarTagFilters.appendChild(allChip);

  allTags.forEach((tag) => {
    const chip = document.createElement('span');
    chip.className = 'sidebar-tag-chip';
    if (state.activeTagFilter === tag.name) {
      chip.classList.add('active');
    }
    chip.style.background = tag.color + '20';
    chip.style.color = tag.color;
    chip.textContent = tag.name;

    chip.addEventListener('click', () => {
      state.activeTagFilter = tag.name;
      renderSidebarTagFilters();
      renderSidebarHosts();
    });

    chip.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      showTagContextMenu(e, tag, chip);
    });

    dom.sidebarTagFilters.appendChild(chip);
  });
}

/** The sidebar group header; label is plain text (escaped here). */
function sidebarGroupHeaderHtml(label, count) {
  return `
      <svg class="group-chevron" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
        <polyline points="6 9 12 15 18 9"></polyline>
      </svg>
      ${escapeHtml(label)}
      <span class="group-count">${escapeHtml(String(count))}</span>
    `;
}

/** A profile's first enabled dynamic (SOCKS5) port forward with a local port, if any. */
function socksForward(profile) {
  return (Array.isArray(profile.portForwards) ? profile.portForwards : []).find(
    (r) => r && r.enabled && r.type === 'dynamic' && r.localPort
  );
}

/** One tag dot per tag; name and color are profile data (escaped). */
function tagDotsHtml(tags) {
  return (Array.isArray(tags) ? tags : []).map((t) =>
    `<span class="host-tag-dot" style="background:${escapeHtml(t && t.color)}" title="${escapeHtml(t && t.name)}"></span>`
  ).join('');
}

/**
 * A sidebar host row. A profile may come from a remote lab (an untrusted
 * peer): every field is escaped, and proto must already be safeProtocol()'s.
 */
function sidebarHostHtml(profile, proto, resvHtml) {
  const socksPf = socksForward(profile);
  const chromeLaunchHtml = socksPf
    ? `<button class="host-chrome-launch"
               title="Launch Chrome via SOCKS5 proxy (127.0.0.1:${escapeHtml(String(socksPf.localPort))})">
         <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>
       </button>`
    : '';
  return `
        <span class="host-dot ${escapeHtml(proto)}"></span>
        <div class="host-info">
          <span class="host-label">${escapeHtml(profile.name || profile.host)}</span>
          <span class="host-address">${escapeHtml(profile.username ? profile.username + '@' : '')}${escapeHtml(profile.host)}</span>
        </div>
        <div class="host-tags">
          ${tagDotsHtml(profile.tags)}
          ${chromeLaunchHtml}
          <span class="host-resv-slot">${resvHtml}</span>
          <button class="host-ai-toggle${profile.aiEnabled ? ' active' : ''}"
                  title="${profile.aiEnabled ? 'AI/MCP access on — click to disable' : 'AI/MCP access off — click to enable'}">AI</button>
        </div>
      `;
}

function renderSidebarHosts() {
  const searchTerm = (dom.sidebarSearchInput.value || '').toLowerCase().trim();
  // Exclude built-in hidden profiles from sidebar host groups
  let profiles = state.profiles.filter((p) => p.id !== LOCAL_PROFILE_ID);

  if (searchTerm) {
    profiles = profiles.filter((p) =>
      (p.name || '').toLowerCase().includes(searchTerm) ||
      (p.host || '').toLowerCase().includes(searchTerm) ||
      (p.username || '').toLowerCase().includes(searchTerm)
    );
  }

  if (state.activeTagFilter) {
    profiles = profiles.filter((p) =>
      (p.tags || []).some((t) => t.name === state.activeTagFilter)
    );
  }

  dom.sidebarHostsList.innerHTML = '';

  // ── Fixed "Local Terminals" section (always shown, not a saved profile) ──
  const localSection = document.createElement('div');
  localSection.className = 'sidebar-group';

  const localIsCollapsed = state.collapsedGroups['__local_section__'] || false;
  const localHeader = document.createElement('div');
  localHeader.className = 'sidebar-group-header' + (localIsCollapsed ? ' collapsed' : '');
  localHeader.innerHTML = `
    <svg class="group-chevron" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
      <polyline points="6 9 12 15 18 9"></polyline>
    </svg>
    Local Terminals
  `;
  localHeader.addEventListener('click', () => {
    state.collapsedGroups['__local_section__'] = !state.collapsedGroups['__local_section__'];
    localHeader.classList.toggle('collapsed');
    localItems.style.display = state.collapsedGroups['__local_section__'] ? 'none' : '';
  });

  const localItems = document.createElement('div');
  localItems.className = 'sidebar-group-items';
  if (localIsCollapsed) localItems.style.display = 'none';

  const newTermTile = document.createElement('div');
  newTermTile.className = 'sidebar-host sidebar-local-tile';
  newTermTile.title = 'Double-click to open a new local terminal';
  newTermTile.innerHTML = `
    <span class="host-dot local"></span>
    <div class="host-info">
      <span class="host-label">New Terminal</span>
      <span class="host-address">~</span>
    </div>
    <svg class="sidebar-local-new-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
      <line x1="12" y1="5" x2="12" y2="19"></line>
      <line x1="5" y1="12" x2="19" y2="12"></line>
    </svg>
  `;
  newTermTile.addEventListener('dblclick', () => {
    removeEmptyState();
    createTab({ protocol: 'local' });
  });

  localItems.appendChild(newTermTile);
  localSection.appendChild(localHeader);
  localSection.appendChild(localItems);
  dom.sidebarHostsList.appendChild(localSection);

  if (profiles.length === 0 && !searchTerm && !state.activeTagFilter) {
    // Only local tile shown — that's fine, no "no saved hosts" message needed
    return;
  }

  if (profiles.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'sidebar-empty';
    empty.textContent = searchTerm || state.activeTagFilter ? 'No matching hosts' : '';
    if (empty.textContent) dom.sidebarHostsList.appendChild(empty);
    return;
  }

  // Group by protocol
  const groups = { ssh: [], telnet: [], ftp: [] };
  profiles.forEach((p) => {
    const key = safeProtocol(p.protocol);
    if (!groups[key]) groups[key] = [];
    groups[key].push(p);
  });

  const protocolLabels = {
    ssh: 'SSH / SFTP / SCP',
    telnet: 'Telnet',
    ftp: 'FTP',
  };

  Object.entries(groups).forEach(([proto, items]) => {
    if (items.length === 0) return;

    const group = document.createElement('div');
    group.className = 'sidebar-group';

    const isCollapsed = state.collapsedGroups[proto] || false;

    const header = document.createElement('div');
    header.className = 'sidebar-group-header' + (isCollapsed ? ' collapsed' : '');
    header.innerHTML = sidebarGroupHeaderHtml(protocolLabels[proto] || proto.toUpperCase(), items.length);

    header.addEventListener('click', () => {
      state.collapsedGroups[proto] = !state.collapsedGroups[proto];
      header.classList.toggle('collapsed');
      itemsContainer.style.display = state.collapsedGroups[proto] ? 'none' : '';
    });

    const itemsContainer = document.createElement('div');
    itemsContainer.className = 'sidebar-group-items';
    if (isCollapsed) itemsContainer.style.display = 'none';

    items.forEach((profile) => {
      const host = document.createElement('div');
      host.className = 'sidebar-host';
      host.dataset.profileId = profile.id;

      // An enabled dynamic (SOCKS5) forward gets a Chrome-launch icon in the row.
      const socksPf = socksForward(profile);
      host.innerHTML = sidebarHostHtml(profile, proto, reservationRingHtml(reservationView(state.reservations, profile.id, resvNow())));

      // AI toggle — stop propagation so dblclick/contextmenu don't fire
      const aiToggle = host.querySelector('.host-ai-toggle');
      aiToggle.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        profile.aiEnabled = !profile.aiEnabled;
        aiToggle.classList.toggle('active', profile.aiEnabled);
        aiToggle.title = profile.aiEnabled ? 'AI/MCP access on — click to disable' : 'AI/MCP access off — click to enable';
        window.terminalAPI.saveProfiles(state.profiles);
      });

      // Chrome-via-proxy launch — stop propagation so dblclick/contextmenu don't fire
      const chromeLaunch = host.querySelector('.host-chrome-launch');
      if (chromeLaunch && socksPf) {
        chromeLaunch.addEventListener('click', async (e) => {
          e.stopPropagation();
          e.preventDefault();
          if (chromeLaunch.classList.contains('launching')) return;
          chromeLaunch.classList.add('launching');
          try {
            await window.terminalAPI.openChromeWithProxy(
              socksPf.localPort,
              socksPf.proxyFilterMode || 'none',
              socksPf.proxyFilterList || ''
            );
          } catch (err) {
            // Chrome not installed / launch failed — flag the button briefly
            chromeLaunch.classList.add('launch-error');
            chromeLaunch.title = 'Chrome not found';
            setTimeout(() => {
              chromeLaunch.classList.remove('launch-error');
              chromeLaunch.title = `Launch Chrome via SOCKS5 proxy (127.0.0.1:${socksPf.localPort})`;
            }, 2500);
          } finally {
            setTimeout(() => chromeLaunch.classList.remove('launching'), 1200);
          }
        });
      }

      host.classList.toggle('selected', state.selectedProfileIds.has(profile.id));
      // Select: click / ⌘-or-Ctrl-click to add or remove / Shift-click for a range.
      host.addEventListener('click', (e) => {
        if (profile.id === LOCAL_PROFILE_ID) return;
        const r = nextSelection(state.selectedProfileIds, visibleHostIds(), state.selectionAnchor, profile.id,
          { toggle: e.metaKey || e.ctrlKey, range: e.shiftKey });
        if (e.shiftKey) e.preventDefault(); // no text selection on Shift-click
        setProfileSelection(r.selected, r.anchor);
      });

      host.addEventListener('dblclick', () => {
        quickConnect(profile);
      });

      host.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        showHostContextMenu(e, profile);
      });

      itemsContainer.appendChild(host);
    });

    group.appendChild(header);
    group.appendChild(itemsContainer);
    dom.sidebarHostsList.appendChild(group);
  });
}

async function adoptTab(tearOffData) {
  removeEmptyState();
  const { ptyId, protocol, name, connectionProfile } = tearOffData;

  const tabId = ++tabIdCounter;
  const pane = document.createElement('div');
  pane.className = 'terminal-pane';
  pane.id = `terminal-pane-${tabId}`;
  dom.terminalContainer.appendChild(pane);

  const filterBar = document.createElement('div');
  filterBar.className = 'serial-filter-bar hidden';
  pane.appendChild(filterBar);

  const viewport = document.createElement('div');
  viewport.className = 'terminal-viewport';
  pane.appendChild(viewport);

  const { term, fitAddon, searchAddon } = createTerminalInstance();
  term.open(viewport);

  const tab = {
    id: tabId,
    ptyId,
    serialId: null,
    isSerial: false,
    protocol: protocol || 'local',
    name: name || 'Terminal',
    term,
    fitAddon,
    searchAddon,
    pane,
    filterBar,
    connectionProfile: connectionProfile || null,
    activeTransferId: null,
    filterActive: false,
    filterPattern: '',
    filterIsRegex: false,
    filterLineBuffer: '',
    filterMatchCount: 0,
    filterTotalCount: 0,
    _filterRegex: null,
  };

  // Before any output is written: the snapshot can itself carry the OSC 7
  // report, which recovers the remote cwd for SCP drops.
  registerRemoteCwdParser(tab);

  // Replay serialized buffer so history is preserved in the new window
  if (tearOffData.serializedBuffer) {
    try {
      term.write(tearOffData.serializedBuffer);
    } catch { /* ignore replay errors */ }
  }

  // Take ownership of the PTY — main process now routes data here and
  // replays anything it held while the PTY had no window.
  const adopted = await window.terminalAPI.adoptTerminal(ptyId);
  // Main may still be typing a password for this PTY; wait for it here too.
  tab._authPending = !!(adopted && adopted.authPending);

  // The PTY can be gone by now — it may have exited during the hand-off, or the
  // tab may already have been sitting on an exit banner when it was dragged.
  // Main has still replayed its dying output, so show the tab with its exit
  // state rather than one that looks alive but silently drops every keystroke.
  if (!adopted || !adopted.success) {
    tab.ptyId = null;
    state.tabs.push(tab);
    renderTabBar();
    activateTab(tabId);
    showExitMessage(tab, null);
    return;
  }

  // Wire input
  term.onData((data) => {
    if (tab.ptyId) window.terminalAPI.sendInput(tab.ptyId, data);
  });

  // Clipboard shortcuts
  term.attachCustomKeyEventHandler((e) => {
    if (e.type !== 'keydown') return true;
    if ((e.metaKey || e.ctrlKey) && e.key === 'c') {
      if (term.hasSelection()) {
        navigator.clipboard.writeText(term.getSelection()).catch(() => {});
        return false;
      }
      return true;
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'v') return false;
    return true;
  });

  // Fit to new window size
  const proposed = fitAddon.proposeDimensions();
  if (proposed && proposed.cols > 0) {
    term.resize(proposed.cols, proposed.rows);
    window.terminalAPI.resizeTerminal(ptyId, proposed.cols, proposed.rows);
  }

  // Normally nothing is lost: main held the PTY's output across the hand-off
  // and replayed it on top of the snapshot, so the screen already matches what
  // the remote app thinks it drew. Only if that hold overflowed is a repaint
  // needed — and a full-screen app (screen/tmux/vim) repaints on SIGWINCH,
  // which the kernel raises only when the size actually CHANGES.
  //
  // Measured against a real `screen`: resizing to the same size emits nothing,
  // and two resizes back-to-back are coalesced into a single SIGWINCH that
  // also sees no net change. The restore has to be delayed to land as its own
  // signal — 50ms was enough, 80ms for margin.
  if (adopted && adopted.lostOutput && proposed && proposed.cols > 0) {
    const { cols, rows } = proposed;
    window.terminalAPI.resizeTerminal(ptyId, cols, Math.max(1, rows - 1));
    setTimeout(() => window.terminalAPI.resizeTerminal(ptyId, cols, rows), 80);
  }

  state.tabs.push(tab);
  flushPendingTerminalEvents(tab);
  renderTabBar();  // Render all tabs in groups
  activateTab(tabId);

  const resizeObserver = new ResizeObserver(() => {
    if (state.activeTabId === tabId) {
      requestAnimationFrame(() => {
        fitAddon.fit();
        if (tab.ptyId) {
          window.terminalAPI.resizeTerminal(tab.ptyId, term.cols, term.rows);
        }
      });
    }
  });
  resizeObserver.observe(pane);
  tab.resizeObserver = resizeObserver;

  wireTabInteractions(tab);

  term.writeln('\x1b[90m[session moved to this window]\x1b[0m');
}

async function quickConnect(profile) {
  // Tear-off: adopt an existing live PTY instead of spawning a new connection
  if (profile._tearOff && profile.ptyId) {
    await adoptTab(profile);
    return;
  }
  removeEmptyState();

  // If profile has pasted key text, save to temp file
  const connectionProfile = { ...profile };
  if (connectionProfile.pemText && !connectionProfile.pemFile) {
    connectionProfile.pemFile = await window.terminalAPI.saveTempKey(connectionProfile.pemText);
  }

  let tabProtocol = connectionProfile.protocol;
  if (connectionProfile.protocol === 'ssh' && connectionProfile.sshMode) {
    tabProtocol = connectionProfile.sshMode === 'terminal' ? 'ssh' : connectionProfile.sshMode;
  }

  await createTab({
    protocol: tabProtocol,
    name: connectionProfile.name || connectionProfile.host,
    host: connectionProfile.host,
    connectionProfile,
  });
}

// ===== Context Menu =====

// Suggest a unique "(copy)" name for a cloned profile, avoiding collisions
// with existingNames. Pure — no DOM/state access.
function suggestCloneName(baseName, existingNames) {
  const taken = new Set((existingNames || []).map((n) => (n || '').trim()));
  const base = (baseName || 'Profile').trim();
  let candidate = `${base} (copy)`;
  let n = 2;
  while (taken.has(candidate)) {
    candidate = `${base} (copy ${n})`;
    n += 1;
  }
  return candidate;
}

// Duplicate a profile with ALL details — host, port, username, password, key
// (file or pasted text), actions, tags, and every option (SSH flags, jump host,
// port-forwards, Cloudflare, SCP settings) — under a suggested unique name, then
// open it in the Connection Manager for review/rename.
function cloneProfile(profile) {
  if (!profile) return;
  const src = state.profiles.find((p) => p.id === profile.id) || profile;
  // JSON deep-copy: nested arrays (actions, portForwards, tags) become
  // independent, and it matches exactly how profiles are persisted.
  const copy = JSON.parse(JSON.stringify(src));
  copy.id = Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
  copy.name = suggestCloneName(src.name || src.host, state.profiles.map((p) => p.name));
  state.profiles.push(copy);
  saveAllProfiles();
  renderProfilesList();
  // Open the clone so the suggested name is visible and pre-selected for editing.
  openConnectionManager(copy);
  if (dom.connName) { dom.connName.focus(); dom.connName.select(); }
}

// ===== Sidebar multi-select → delete several profiles at once =====

/**
 * The selection after a click on `clickedId`. Pure: returns a new Set.
 * toggle (⌘/Ctrl): add or remove one; range (Shift): anchor..clicked in `orderedIds`;
 * otherwise just the clicked one. The anchor moves except on a range.
 */
function nextSelection(selected, orderedIds, anchorId, clickedId, opts) {
  const { toggle = false, range = false } = opts || {};
  const a = orderedIds.indexOf(anchorId);
  const b = orderedIds.indexOf(clickedId);
  if (range && a !== -1 && b !== -1) {
    return { selected: new Set(orderedIds.slice(Math.min(a, b), Math.max(a, b) + 1)), anchor: anchorId };
  }
  if (toggle) {
    const next = new Set(selected);
    if (next.has(clickedId)) next.delete(clickedId); else next.add(clickedId);
    return { selected: next, anchor: clickedId };
  }
  return { selected: new Set([clickedId]), anchor: clickedId };
}

/** The one confirmation for deleting `names` (list shortened after 10). */
function deleteConfirmText(names, isWeb) {
  const shown = names.slice(0, 10).map((n) => `• ${n}`);
  if (names.length > 10) shown.push(`…and ${names.length - 10} more`);
  const head = `Delete ${names.length} profile${names.length === 1 ? '' : 's'}?`;
  const warn = isWeb ? '\n\nThe profile list is shared: this deletes them for everyone on this server.' : '';
  return `${head}${warn}\n\n${shown.join('\n')}`;
}

/** Host ids in the order shown, skipping collapsed groups and the built-in local terminal. */
function visibleHostIds() {
  return [...document.querySelectorAll('.sidebar-host[data-profile-id]')]
    .filter((el) => el.offsetParent !== null && el.dataset.profileId !== LOCAL_PROFILE_ID)
    .map((el) => el.dataset.profileId);
}

function setProfileSelection(selected, anchor = state.selectionAnchor) {
  state.selectedProfileIds = selected;
  state.selectionAnchor = anchor;
  document.querySelectorAll('.sidebar-host[data-profile-id]').forEach((el) => {
    el.classList.toggle('selected', selected.has(el.dataset.profileId));
  });
}

function deleteSelectedProfiles() {
  const ids = state.selectedProfileIds;
  const doomed = state.profiles.filter((p) => ids.has(p.id) && p.id !== LOCAL_PROFILE_ID);
  if (!doomed.length) return;
  if (!confirm(deleteConfirmText(doomed.map((p) => p.name || p.host), !!window.terminalAPI.isWeb))) return;
  const gone = new Set(doomed.map((p) => p.id));
  state.profiles = state.profiles.filter((p) => !gone.has(p.id));
  setProfileSelection(new Set(), null);
  saveAllProfiles();
  renderProfilesList();
}

function showMultiSelectMenu(e) {
  dismissContextMenu();
  const menu = document.createElement('div');
  menu.className = 'context-menu';
  menu.style.left = `${e.clientX}px`;
  menu.style.top = `${e.clientY}px`;
  const item = (text, cls, onClick) => {
    const el = document.createElement('div');
    el.className = `context-menu-item ${cls}`.trim();
    el.textContent = text;
    el.addEventListener('click', () => { dismissContextMenu(); onClick(); });
    menu.appendChild(el);
  };
  item(`Delete ${state.selectedProfileIds.size} profiles…`, 'danger', deleteSelectedProfiles);
  item('Clear selection', '', () => setProfileSelection(new Set(), null));
  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  if (rect.right > window.innerWidth) menu.style.left = `${window.innerWidth - rect.width - 8}px`;
  if (rect.bottom > window.innerHeight) menu.style.top = `${window.innerHeight - rect.height - 8}px`;
  setTimeout(() => {
    document.addEventListener('click', dismissContextMenu, { once: true });
    document.addEventListener('contextmenu', dismissContextMenu, { once: true });
  }, 0);
}

/** Delete (or ⌘/Ctrl+Backspace) deletes the selection; Esc clears it. Never while typing. */
function setupSidebarSelectionKeys() {
  document.addEventListener('keydown', (e) => {
    if (!state.selectedProfileIds.size) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return; // xterm types into a textarea
    if (document.querySelector('.modal:not(.hidden)')) return; // a dialog is open
    if (e.key === 'Delete' || (e.key === 'Backspace' && (e.metaKey || e.ctrlKey))) {
      e.preventDefault();
      deleteSelectedProfiles();
    } else if (e.key === 'Escape') {
      setProfileSelection(new Set(), null);
    }
  });
}

function showHostContextMenu(e, profile) {
  // Right-click inside a multi-selection acts on the whole selection.
  if (state.selectedProfileIds.size > 1 && state.selectedProfileIds.has(profile.id)) {
    showMultiSelectMenu(e);
    return;
  }
  // Remove any existing context menu
  dismissContextMenu();

  const menu = document.createElement('div');
  menu.className = 'context-menu';
  menu.style.left = e.clientX + 'px';
  menu.style.top = e.clientY + 'px';

  const connectItem = document.createElement('div');
  connectItem.className = 'context-menu-item';
  connectItem.innerHTML = `
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <path d="M5 12h14"></path><path d="M12 5l7 7-7 7"></path>
    </svg>
    Connect
  `;
  connectItem.addEventListener('click', () => {
    dismissContextMenu();
    quickConnect(profile);
  });

  const editItem = document.createElement('div');
  editItem.className = 'context-menu-item';
  editItem.innerHTML = `
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
    </svg>
    Edit
  `;
  editItem.addEventListener('click', () => {
    dismissContextMenu();
    openConnectionManager(profile);
  });

  const cloneItem = document.createElement('div');
  cloneItem.className = 'context-menu-item';
  cloneItem.innerHTML = `
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
    </svg>
    Duplicate
  `;
  cloneItem.addEventListener('click', () => {
    dismissContextMenu();
    cloneProfile(profile);
  });

  const deleteItem = document.createElement('div');
  deleteItem.className = 'context-menu-item danger';
  deleteItem.innerHTML = `
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <polyline points="3 6 5 6 21 6"></polyline>
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
    </svg>
    Delete
  `;
  deleteItem.addEventListener('click', () => {
    dismissContextMenu();
    const confirmed = confirm(`Delete "${profile.name || profile.host}"?`);
    if (!confirmed) return;
    state.profiles = state.profiles.filter((p) => p.id !== profile.id);
    saveAllProfiles();
    renderProfilesList();
  });

  menu.appendChild(connectItem);
  reservationMenuItems(profile).forEach((el) => menu.appendChild(el));
  menu.appendChild(editItem);
  menu.appendChild(cloneItem);
  menu.appendChild(deleteItem);
  document.body.appendChild(menu);

  // Adjust if overflows viewport
  const rect = menu.getBoundingClientRect();
  if (rect.right > window.innerWidth) {
    menu.style.left = (window.innerWidth - rect.width - 8) + 'px';
  }
  if (rect.bottom > window.innerHeight) {
    menu.style.top = (window.innerHeight - rect.height - 8) + 'px';
  }

  // Dismiss on click outside
  setTimeout(() => {
    document.addEventListener('click', dismissContextMenu, { once: true });
    document.addEventListener('contextmenu', dismissContextMenu, { once: true });
  }, 0);
}

function dismissContextMenu() {
  const existing = document.querySelector('.context-menu');
  if (existing) existing.remove();
}

// ===== Device reservations (web lab only) =====
// The server (src/web/reservations.js) enforces the lock; this only shows it
// and offers reserve / extend / release. Desktop: state.reservations stays null
// and none of this renders.

const RESV_CHOICES = [[30, '30m'], [60, '1h'], [120, '2h'], [240, '4h']];
const RESV_WARN_MINS = 5;
const resvNow = () => Date.now() + state.resvClockOffset;

/** What the sidebar shows for one profile, or null when it is free. Pure. */
function reservationView(resv, profileId, nowMs) {
  const r = resv && resv.items && resv.items[profileId];
  if (!r || r.until <= nowMs) return null;
  const left = r.until - nowMs;
  const minsLeft = Math.max(1, Math.ceil(left / 60000));
  return {
    mine: r.holder === resv.me,
    holder: r.holder,
    minsLeft,
    fraction: Math.min(1, left / Math.max(1, r.until - r.start)),
    label: minsLeft < 60 ? `${minsLeft} min`
      : minsLeft % 60 ? `${Math.floor(minsLeft / 60)} h ${minsLeft % 60} min` : `${minsLeft / 60} h`,
  };
}

/** A ring that empties as time runs out; someone else's carries a lock. */
function reservationRingHtml(v) {
  if (!v) return '';
  const c = 31.42; // 2π × r(5)
  const cls = `${v.mine ? 'mine' : 'theirs'}${v.minsLeft <= 5 ? ' ending' : ''}`;
  const title = v.mine ? `Reserved by you: ${v.label} left` : `Locked: reserved by ${v.holder}, ${v.label} left`;
  const lock = v.mine ? '' : '<g class="resv-lock"><rect x="5" y="6.6" width="4" height="3" rx="0.6"></rect><path d="M5.9 6.6V5.8a1.1 1.1 0 0 1 2.2 0v0.8"></path></g>';
  return `<span class="host-resv ${cls}" title="${escapeHtml(title)}"><svg width="14" height="14" viewBox="0 0 14 14">`
    + '<circle class="resv-track" cx="7" cy="7" r="5"></circle>'
    + `<circle class="resv-left" cx="7" cy="7" r="5" stroke-dasharray="${c}" stroke-dashoffset="${(c * (1 - v.fraction)).toFixed(2)}" transform="rotate(-90 7 7)"></circle>`
    + `${lock}</svg></span>`;
}

function refreshReservationRings() {
  document.querySelectorAll('.sidebar-host[data-profile-id]').forEach((el) => {
    const slot = el.querySelector('.host-resv-slot');
    if (slot) slot.innerHTML = reservationRingHtml(reservationView(state.reservations, el.dataset.profileId, resvNow()));
  });
}

async function resvAction(fn) {
  dismissContextMenu();
  try { await fn(); } catch (err) { alert(err.message || String(err)); }
}

/** Context-menu rows for a profile: reserve, or extend/release, or who holds it. */
function reservationMenuItems(profile) {
  if (!state.reservations) return [];
  const api = window.terminalAPI;
  const v = reservationView(state.reservations, profile.id, resvNow());
  const row = (text, cls = '') => {
    const el = document.createElement('div');
    el.className = `context-menu-item ${cls}`.trim();
    el.textContent = text;
    return el;
  };
  const durationRow = (label) => {
    const el = row(`${label}:`, 'resv-row');
    RESV_CHOICES.forEach(([mins, text]) => {
      const b = document.createElement('button');
      b.className = 'resv-choice';
      b.textContent = text;
      b.addEventListener('click', (e) => { e.stopPropagation(); resvAction(() => api.reserveDevice(profile.id, mins)); });
      el.appendChild(b);
    });
    return el;
  };
  if (!v) return [durationRow('Reserve')];
  if (v.mine) {
    const release = row('Release reservation');
    release.addEventListener('click', () => resvAction(() => api.releaseDevice(profile.id)));
    return [durationRow(`Extend (${v.label} left)`), release];
  }
  const items = [row(`Locked: ${v.holder}, ${v.label} left`, 'disabled')];
  if (state.reservations.admin) {
    const force = row('Release reservation (admin)', 'danger');
    force.addEventListener('click', () => {
      if (confirm(`Release ${v.holder}'s reservation on "${profile.name || profile.host}"?`)) {
        resvAction(() => api.releaseDevice(profile.id));
      } else dismissContextMenu();
    });
    items.push(force);
  }
  return items;
}

/** Option (b): someone reserved a device you are on — say so in that tab; it stays open. */
function warnTabsOnReservedDevices() {
  state.tabs.forEach((tab) => {
    const id = tab.connectionProfile && tab.connectionProfile.id;
    const r = id && state.reservations.items[id];
    if (!r || r.holder === state.reservations.me || tab._resvWarned === `${r.holder}:${r.start}`) return;
    tab._resvWarned = `${r.holder}:${r.start}`;
    const v = reservationView(state.reservations, id, resvNow());
    if (v) tab.term.write(`\r\n\x1b[33m[${r.holder} reserved this device for ${v.label}. This session stays open; new connections are blocked until the reservation ends.]\x1b[0m\r\n`);
  });
}

/** A few minutes before your own reservation ends, offer to extend it. */
function warnReservationsEnding() {
  if (!state.reservations) return;
  Object.entries(state.reservations.items).forEach(([id, r]) => {
    const v = reservationView(state.reservations, id, resvNow());
    if (!v || !v.mine || v.minsLeft > RESV_WARN_MINS) return;
    const key = `resv-warn-${id}-${r.until}`;
    if (document.getElementById(key)) return;
    document.querySelectorAll(`.resv-banner[data-profile-id="${CSS.escape(id)}"]`).forEach((b) => b.remove());
    const profile = state.profiles.find((p) => p.id === id);
    const bar = document.createElement('div');
    bar.className = 'resv-banner';
    bar.id = key;
    bar.dataset.profileId = id;
    bar.setAttribute('role', 'alert');
    const text = document.createElement('span');
    text.textContent = `Your reservation of "${profile ? profile.name || profile.host : id}" ends in ${v.label}.`;
    const extend = document.createElement('button');
    extend.textContent = 'Extend 30 min';
    extend.addEventListener('click', () => { bar.remove(); resvAction(() => window.terminalAPI.reserveDevice(id, 30)); });
    const close = document.createElement('button');
    close.textContent = 'Dismiss';
    close.addEventListener('click', () => bar.remove());
    bar.append(text, extend, close);
    document.body.appendChild(bar);
  });
}

async function initReservations() {
  const api = window.terminalAPI;
  if (!api.isWeb || typeof api.listReservations !== 'function') return;
  const apply = (list) => {
    if (!list || !list.items) return;
    state.reservations = { ...(state.reservations || {}), ...list };
    state.resvClockOffset = (list.now || Date.now()) - Date.now();
    refreshReservationRings();
    warnTabsOnReservedDevices();
    warnReservationsEnding();
  };
  apply(await api.listReservations());
  api.onReservationsChanged(apply);
  // ponytail: a 30 s tick is enough for minute-level countdowns.
  setInterval(() => { refreshReservationRings(); warnReservationsEnding(); }, 30000);
}

// ===== Tag Context Menu (Rename / Delete) =====

function showTagContextMenu(e, tag, chipElement) {
  dismissContextMenu();

  const menu = document.createElement('div');
  menu.className = 'context-menu';
  menu.style.left = e.clientX + 'px';
  menu.style.top = e.clientY + 'px';

  const renameItem = document.createElement('div');
  renameItem.className = 'context-menu-item';
  renameItem.innerHTML = `
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
    </svg>
    Rename
  `;
  renameItem.addEventListener('click', () => {
    dismissContextMenu();
    startInlineTagRename(tag, chipElement);
  });

  const deleteItem = document.createElement('div');
  deleteItem.className = 'context-menu-item danger';
  deleteItem.innerHTML = `
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <polyline points="3 6 5 6 21 6"></polyline>
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
    </svg>
    Delete from all hosts
  `;
  deleteItem.addEventListener('click', () => {
    dismissContextMenu();
    deleteTagGlobally(tag.name);
  });

  menu.appendChild(renameItem);
  menu.appendChild(deleteItem);
  document.body.appendChild(menu);

  // Adjust if menu overflows viewport
  const rect = menu.getBoundingClientRect();
  if (rect.right > window.innerWidth)  menu.style.left = (window.innerWidth  - rect.width  - 8) + 'px';
  if (rect.bottom > window.innerHeight) menu.style.top  = (window.innerHeight - rect.height - 8) + 'px';

  setTimeout(() => {
    document.addEventListener('click', dismissContextMenu, { once: true });
    document.addEventListener('contextmenu', dismissContextMenu, { once: true });
  }, 0);
}

function startInlineTagRename(tag, chipElement) {
  const input = document.createElement('input');
  input.className = 'tag-chip-rename-input';
  input.value = tag.name;

  chipElement.innerHTML = '';
  chipElement.appendChild(input);
  input.focus();
  input.select();

  const commit = () => {
    const newName = input.value.trim();
    if (newName && newName !== tag.name) {
      renameTagGlobally(tag.name, newName);
    } else {
      renderSidebarTagFilters(); // revert with no change
    }
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter')  { e.preventDefault(); commit(); }
    if (e.key === 'Escape') { renderSidebarTagFilters(); }
  });
  input.addEventListener('blur', commit);
}

function renameTagGlobally(oldName, newName) {
  state.profiles = state.profiles.map((profile) => ({
    ...profile,
    tags: (profile.tags || []).map((t) =>
      t.name === oldName ? { ...t, name: newName } : t
    ),
  }));
  if (state.activeTagFilter === oldName) state.activeTagFilter = newName;
  saveAllProfiles();
}

function deleteTagGlobally(tagName) {
  state.profiles = state.profiles.map((profile) => ({
    ...profile,
    tags: (profile.tags || []).filter((t) => t.name !== tagName),
  }));
  if (state.activeTagFilter === tagName) state.activeTagFilter = null;
  saveAllProfiles();
}

// ===== Tags Management =====

function renderFormTags() {
  dom.connTagsList.innerHTML = '';
  state.currentTags.forEach((tag, index) => {
    const pill = document.createElement('span');
    pill.className = 'tag-pill';
    pill.style.background = tag.color + '25';
    pill.style.color = tag.color;
    pill.innerHTML = `${escapeHtml(tag.name)}<button class="tag-remove" data-index="${index}">&times;</button>`;
    dom.connTagsList.appendChild(pill);
  });

  // Wire remove buttons
  dom.connTagsList.querySelectorAll('.tag-remove').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const idx = parseInt(btn.dataset.index);
      state.currentTags.splice(idx, 1);
      renderFormTags();
      // Auto-persist tag removal for existing profiles so changes are
      // immediately visible to the MCP bridge without a Save click.
      persistTagsIfEditing();
    });
  });
}

// Immediately persist state.currentTags back into state.profiles and save to
// disk — but ONLY when editing an existing profile (editingProfileId is set).
// This makes tag changes (add / remove) immediately visible to the MCP bridge
// without requiring the user to also click the Save Profile button.
function persistTagsIfEditing() {
  if (!state.editingProfileId) return;
  const index = state.profiles.findIndex((p) => p.id === state.editingProfileId);
  if (index === -1) return;
  // Patch only the tags field; leave everything else untouched.
  state.profiles[index] = { ...state.profiles[index], tags: [...state.currentTags] };
  saveAllProfiles();
}

function addTag() {
  const name = dom.connTagInput.value.trim();
  if (!name) return;

  const color = dom.connTagColor.value;

  // Don't add duplicate names
  if (state.currentTags.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
    dom.connTagInput.value = '';
    hideTagSuggestions();
    return;
  }

  state.currentTags.push({ name, color });
  dom.connTagInput.value = '';
  hideTagSuggestions();
  renderFormTags();
  // Auto-persist tag addition for existing profiles so the MCP bridge sees
  // the new tag immediately — no Save Profile click required.
  persistTagsIfEditing();
}

function hideTagSuggestions() {
  dom.tagSuggestions.classList.add('hidden');
  dom.tagSuggestions.innerHTML = '';
}

function showTagSuggestions(filter) {
  const allExisting = getAllTags();
  const already = new Set(state.currentTags.map((t) => t.name.toLowerCase()));
  const q = filter.toLowerCase();

  const matches = allExisting.filter(
    (t) => !already.has(t.name.toLowerCase()) &&
            t.name.toLowerCase().includes(q)
  );

  if (matches.length === 0) {
    hideTagSuggestions();
    return;
  }

  dom.tagSuggestions.innerHTML = '';
  matches.forEach((tag) => {
    const item = document.createElement('div');
    item.className = 'tag-suggestion-item';
    item.innerHTML = `
      <span class="tag-suggestion-dot" style="background:${escapeHtml(tag.color)}"></span>
      <span>${escapeHtml(tag.name)}</span>
    `;

    // mousedown fires before blur so the click registers before the dropdown hides
    item.addEventListener('mousedown', (e) => {
      e.preventDefault();
      // Reuse the existing tag's color
      dom.connTagColor.value = tag.color;
      dom.connTagInput.value = tag.name;
      addTag();
    });

    dom.tagSuggestions.appendChild(item);
  });

  dom.tagSuggestions.classList.remove('hidden');
}

// ===== Connection Manager =====

function openConnectionManager(profileToEdit = null) {
  dom.connectionModal.classList.remove('hidden');
  resetConnectionForm();
  renderProfilesList();
  if (profileToEdit) {
    selectProfile(profileToEdit);
  }
}

function closeConnectionManager() {
  dom.connectionModal.classList.add('hidden');
}

function resetConnectionForm() {
  state.editingProfileId = null;
  state.sshMode = 'terminal';
  state.scpDirection = 'upload';
  state.authType = 'key';
  state.keyMode = 'file';
  state.currentTags = [];
  dom.connectionForm.reset();
  dom.connPort.value = '';
  dom.connPem.value = '';
  dom.connPemText.value = '';
  dom.connPassword.value = '';
  dom.btnDeleteProfile.classList.add('hidden');

  setAuthType('key');
  setKeyMode('file');

  setSSHMode('terminal');

  document.querySelectorAll('.direction-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.direction === 'upload');
  });
  dom.connSCPDirection.value = 'upload';

  renderFormTags();

  // Clear actions state
  state.currentActions  = [];
  state.editingActionId = null;
  dom.actionEditor.classList.add('hidden');
  renderActionsList();

  updateProtocolSections();

  document.querySelectorAll('.profile-item.selected').forEach((el) => {
    el.classList.remove('selected');
  });

  setSaveButtonMode('save');
}

function updateProtocolSections() {
  const protocol = dom.connProtocol.value;

  const defaultPorts = { ssh: 22, telnet: 23, ftp: 21 };

  if (!dom.connPort.value) {
    dom.connPort.placeholder = String(defaultPorts[protocol] || '');
  }

  const isSSH = protocol === 'ssh';
  const isSerial = protocol === 'serial';

  // Hide host/port/username rows for serial (not applicable)
  const hostRow = dom.connHost?.closest('.form-row') || dom.connHost?.parentElement?.closest('.form-row');
  if (hostRow) hostRow.classList.toggle('hidden', isSerial);

  dom.authSection.classList.toggle('hidden', !isSSH);
  dom.sshModeSection.classList.toggle('hidden', !isSSH);
  dom.sshCommonOptions.classList.toggle('hidden', !isSSH);
  dom.scpTransferSection.classList.toggle('hidden', !(isSSH && state.sshMode === 'scp'));
  // SCP-only option cards
  document.querySelectorAll('.scp-only-option').forEach((el) => {
    el.classList.toggle('hidden', !(isSSH && state.sshMode === 'scp'));
  });
  dom.telnetOptionsSection.classList.toggle('hidden', protocol !== 'telnet');
  dom.ftpOptionsSection.classList.toggle('hidden', protocol !== 'ftp');
  dom.serialOptionsSection.classList.toggle('hidden', !isSerial);
  dom.cloudflareSection?.classList.toggle('hidden', !isSSH);
  dom.jumpHostSection?.classList.toggle('hidden', !isSSH);
  dom.portForwardSection?.classList.toggle('hidden', !isSSH);

  if (isSerial) {
    populateSerialPorts();
  }
}

function setAuthType(authType) {
  // Never let a bad value through: an undefined here is what wiped passwords.
  state.authType = (authType === 'password' || authType === 'key' || authType === 'none')
    ? authType
    : 'key';
  // [data-auth] only — the jump-host buttons share this class.
  document.querySelectorAll('.auth-type-btn[data-auth]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.auth === state.authType);
  });
  authType = state.authType;
  dom.authKeySection.classList.toggle('hidden', authType !== 'key');
  dom.authPasswordSection.classList.toggle('hidden', authType !== 'password');
}

function setKeyMode(mode) {
  state.keyMode = mode;
  document.querySelectorAll('.key-toggle-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.keymode === mode);
  });
  dom.keyFileSection.classList.toggle('hidden', mode !== 'file');
  dom.keyPasteSection.classList.toggle('hidden', mode !== 'paste');
}

function setSSHMode(mode) {
  state.sshMode = mode;
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });
  dom.scpTransferSection.classList.toggle('hidden', mode !== 'scp');
  // Show/hide SCP-specific option cards
  document.querySelectorAll('.scp-only-option').forEach((el) => {
    el.classList.toggle('hidden', mode !== 'scp');
  });
}

function setProxyAuthType(type) {
  state.proxyAuthType = type;
  // [data-proxy-auth] distinguishes these from main auth buttons ([data-auth])
  document.querySelectorAll('.auth-type-btn[data-proxy-auth]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.proxyAuth === type);
  });
  dom.proxyKeyRow.classList.toggle('hidden', type !== 'key');
  dom.proxyPasswordRow.classList.toggle('hidden', type !== 'password');
}

/** One port-forward rule row; the rule is profile data, so every value is escaped. */
function pfRuleHtml(rule) {
  const isDynamic = rule.type === 'dynamic';
  return `
      <input type="checkbox" class="pf-toggle" title="Enable this rule" ${rule.enabled ? 'checked' : ''}>
      <select class="pf-type-select">
        <option value="dynamic"  ${rule.type === 'dynamic'  ? 'selected' : ''}>SOCKS5 Dynamic</option>
        <option value="local"    ${rule.type === 'local'    ? 'selected' : ''}>Local Forward</option>
        <option value="remote"   ${rule.type === 'remote'   ? 'selected' : ''}>Remote Forward</option>
      </select>
      <span class="pf-label">Port</span>
      <input type="number" class="pf-local-port" placeholder="1080" min="1" max="65535" value="${escapeHtml(rule.localPort || '')}">
      <span class="pf-sep pf-arrow ${isDynamic ? 'hidden' : ''}">→</span>
      <input type="text"   class="pf-remote-host ${isDynamic ? 'hidden' : ''}" placeholder="192.168.2.120" value="${escapeHtml(rule.remoteHost || '')}">
      <span class="pf-sep ${isDynamic ? 'hidden' : ''}">:</span>
      <input type="number" class="pf-remote-port ${isDynamic ? 'hidden' : ''}" placeholder="80" min="1" max="65535" value="${escapeHtml(rule.remotePort || '')}">
      <button type="button" class="btn-pf-remove" title="Remove rule">×</button>
    `;
}

/** The SOCKS5 filter row of a dynamic rule. */
function pfFilterRowHtml(rule) {
  const fMode = rule.proxyFilterMode || 'none';
  return `
        <span class="pf-label" style="opacity:0.6;font-size:11px;width:auto;">Filter</span>
        <div class="pf-filter-btns">
          <button type="button" class="pf-filter-btn${fMode==='none'?' active':''}" data-fmode="none">All traffic</button>
          <button type="button" class="pf-filter-btn${fMode==='include'?' active':''}" data-fmode="include">Include only</button>
          <button type="button" class="pf-filter-btn${fMode==='exclude'?' active':''}" data-fmode="exclude">Exclude</button>
        </div>
        <input type="text" class="pf-filter-list${fMode==='none'?' hidden':''}"
               placeholder="192.168.2.0/24, *.company.com, 10.0.0.5"
               value="${escapeHtml(rule.proxyFilterList || '')}">
      `;
}

function renderPfRules() {
  dom.pfRulesList.innerHTML = '';
  state.currentPortForwards.forEach((rule, idx) => {
    const row = document.createElement('div');
    row.className = 'pf-rule';

    const isDynamic = rule.type === 'dynamic';

    row.innerHTML = pfRuleHtml(rule);

    // enable/disable toggle
    row.querySelector('.pf-toggle').addEventListener('change', (e) => {
      state.currentPortForwards[idx].enabled = e.target.checked;
    });

    // type select — show/hide remote fields
    row.querySelector('.pf-type-select').addEventListener('change', (e) => {
      state.currentPortForwards[idx].type = e.target.value;
      const dyn = e.target.value === 'dynamic';
      row.querySelectorAll('.pf-sep').forEach(s => s.classList.toggle('hidden', dyn));
      row.querySelector('.pf-remote-host').classList.toggle('hidden', dyn);
      row.querySelector('.pf-remote-port').classList.toggle('hidden', dyn);
    });

    // live-update state on input
    row.querySelector('.pf-local-port').addEventListener('input', (e) => {
      state.currentPortForwards[idx].localPort = parseInt(e.target.value) || null;
    });
    row.querySelector('.pf-remote-host').addEventListener('input', (e) => {
      state.currentPortForwards[idx].remoteHost = e.target.value.trim();
    });
    row.querySelector('.pf-remote-port').addEventListener('input', (e) => {
      state.currentPortForwards[idx].remotePort = parseInt(e.target.value) || null;
    });

    // remove
    row.querySelector('.btn-pf-remove').addEventListener('click', () => {
      state.currentPortForwards.splice(idx, 1);
      renderPfRules();
      setSaveButtonMode('save');
    });

    // Filter row — only for Dynamic (SOCKS5) rules
    if (isDynamic) {
      const fMode = rule.proxyFilterMode || 'none';
      const filterRow = document.createElement('div');
      filterRow.className = 'pf-filter-row';
      filterRow.innerHTML = pfFilterRowHtml(rule);
      filterRow.querySelectorAll('.pf-filter-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const newMode = btn.dataset.fmode;
          state.currentPortForwards[idx].proxyFilterMode = newMode;
          filterRow.querySelectorAll('.pf-filter-btn').forEach(b => b.classList.toggle('active', b.dataset.fmode === newMode));
          filterRow.querySelector('.pf-filter-list').classList.toggle('hidden', newMode === 'none');
          setSaveButtonMode('save');
          renderPfRules();
        });
      });
      filterRow.querySelector('.pf-filter-list').addEventListener('input', (e) => {
        state.currentPortForwards[idx].proxyFilterList = e.target.value;
      });
      row.appendChild(filterRow);
    }

    dom.pfRulesList.appendChild(row);
  });

  // Show "Open Chrome" button only when at least one enabled Dynamic rule exists
  const socksPf = state.currentPortForwards.find(r => r.enabled && r.type === 'dynamic' && r.localPort);
  if (dom.btnOpenChromeProxy) {
    dom.btnOpenChromeProxy.style.display = socksPf ? '' : 'none';
    dom.btnOpenChromeProxy.dataset.port       = socksPf ? String(socksPf.localPort) : '';
    dom.btnOpenChromeProxy.dataset.filterMode = socksPf ? (socksPf.proxyFilterMode || 'none') : '';
    dom.btnOpenChromeProxy.dataset.filterList = socksPf ? (socksPf.proxyFilterList || '') : '';
  }
}

// ---------------------------------------------------------------------------
// Cloudflare Access detection helpers
// ---------------------------------------------------------------------------

/**
 * Set the cloudflared status indicator.
 * state: 'idle' | 'detecting' | 'found' | 'notfound'
 */
function setCfStatus(state_) {
  const icons = { idle: '', detecting: '⏳', found: '✅', notfound: '❌' };
  const texts = {
    idle: '',
    detecting: 'Checking for cloudflared…',
    found: '',      // filled in by caller with version string
    notfound: 'cloudflared not found — install via Homebrew or enter path below',
  };
  dom.cfStatus.className = `cf-status cf-status-${state_}`;
  dom.cfStatusIcon.textContent = icons[state_] || '';
  if (state_ !== 'found') dom.cfStatusText.textContent = texts[state_] || '';
  // Show path input when not found so user can supply path
  dom.cfPathRow.classList.toggle('hidden', state_ !== 'notfound');
}

/**
 * Detect cloudflared binary, update status UI.
 * overridePath: string|null — if set, try that path first.
 */
async function runCloudflaredDetect(overridePath) {
  setCfStatus('detecting');
  try {
    const result = await window.terminalAPI.cloudflaredFind(overridePath || null);
    if (result && result.path) {
      dom.cfStatusIcon.textContent = '✅';
      dom.cfStatusText.textContent = `Found: ${result.path}  (${result.version || 'version unknown'})`;
      dom.cfStatus.className = 'cf-status cf-status-found';
      dom.cfPathRow.classList.add('hidden');
      // Store detected path in input so it's saved with profile
      if (!dom.cfPathInput.value.trim()) {
        dom.cfPathInput.value = result.path;
      }
    } else {
      setCfStatus('notfound');
    }
  } catch {
    setCfStatus('notfound');
  }
}

function setSCPDirection(direction) {
  state.scpDirection = direction;
  dom.connSCPDirection.value = direction;
  document.querySelectorAll('.direction-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.direction === direction);
  });
}

function getFormData() {
  const protocol = dom.connProtocol.value;
  const data = {
    name: dom.connName.value.trim(),
    protocol,
    host: dom.connHost.value.trim(),
    port: dom.connPort.value ? parseInt(dom.connPort.value) : null,
    username: dom.connUsername.value.trim(),
    tags: [...state.currentTags],
  };

  if (protocol === 'ssh') {
    data.sshMode = state.sshMode;
    data.authType = state.authType;
    data.keyMode = state.keyMode;
    data.pemFile = (state.authType === 'key' && state.keyMode === 'file') ? (dom.connPem.value || null) : null;
    data.pemText = (state.authType === 'key' && state.keyMode === 'paste') ? (dom.connPemText.value || null) : null;
    // Only clear the password when the user has actually chosen a non-password
    // auth mode. Deriving "no password" from a state field that could be
    // corrupt is how the saved secret got destroyed.
    data.password = state.authType === 'password' ? dom.connPassword.value : null;

    data.compression = dom.optCompression.checked;
    data.verbose = dom.optVerbose.checked;
    data.agentForwarding = dom.optAgentForwarding.checked;
    data.x11Forwarding = dom.optX11Forwarding.checked;
    data.strictHostOff = dom.optStrictHostOff.checked;
    data.keepAlive = dom.optKeepAlive.checked;
    data.ipv4 = dom.optIpv4.checked;
    data.ipv6 = dom.optIpv6.checked;
    data.scpRecursive = dom.optScpRecursive.checked;
    data.scpLegacy = dom.optScpLegacy.checked;
    data.extraOptions = dom.connExtraOptions.value.trim();

    data.cloudflareAccess = dom.cfAccessEnabled.checked;
    data.cloudflaredPath = dom.cfAccessEnabled.checked ? (dom.cfPathInput.value.trim() || null) : null;
    // Jump Host
    data.proxyEnabled  = dom.proxyEnabled.checked;
    data.proxyHost     = dom.proxyEnabled.checked ? (dom.proxyHost.value.trim() || null) : null;
    data.proxyPort     = dom.proxyEnabled.checked && dom.proxyPort.value ? parseInt(dom.proxyPort.value, 10) : null;
    data.proxyUsername = dom.proxyEnabled.checked ? (dom.proxyUsername.value.trim() || null) : null;
    data.proxyAuthType = state.proxyAuthType;
    data.proxyPemFile  = state.proxyAuthType === 'key' ? (dom.proxyPemFile.value.trim() || null) : null;
    data.proxyPassword = state.proxyAuthType === 'password' ? dom.proxyPasswordInput.value : null;
    data.portForwards = state.currentPortForwards.map(r => ({ ...r }));

    if (state.sshMode === 'scp') {
      data.direction = state.scpDirection;
      data.localPath = dom.connSCPLocal.value.trim();
      data.remotePath = dom.connSCPRemote.value.trim();
    }
  } else if (protocol === 'telnet') {
    data.telnetOptions = dom.connTelnetOptions.value.trim();
  } else if (protocol === 'ftp') {
    data.ftpOptions = dom.connFTPOptions.value.trim();
  } else if (protocol === 'serial') {
    data.serialPort = dom.serialPort.value;
    data.baudRate = dom.serialBaud.value;
    data.dataBits = dom.serialDatabits.value;
    data.stopBits = dom.serialStopbits.value;
    data.parity = dom.serialParity.value;
    data.flowControl = dom.serialFlow.value;
  }

  // Actions are protocol-agnostic — include for all connection types
  data.actions = state.currentActions.map(a => ({ ...a }));

  return data;
}

function populateForm(profile) {
  dom.connName.value = profile.name || '';
  dom.connProtocol.value = profile.protocol || 'ssh';
  dom.connHost.value = profile.host || '';
  dom.connPort.value = profile.port || '';
  dom.connUsername.value = profile.username || '';
  dom.connPem.value = profile.pemFile || '';
  dom.connPassword.value = profile.password || '';

  state.currentTags = [...(profile.tags || [])];
  renderFormTags();

  dom.connPemText.value = profile.pemText || '';

  if (profile.protocol === 'ssh') {
    state.authType = profile.authType || 'key';
    setAuthType(state.authType);

    state.keyMode = profile.keyMode || 'file';
    setKeyMode(state.keyMode);

    state.sshMode = profile.sshMode || 'terminal';
    setSSHMode(state.sshMode);

    dom.optCompression.checked = profile.compression || false;
    dom.optVerbose.checked = profile.verbose || false;
    dom.optAgentForwarding.checked = profile.agentForwarding || false;
    dom.optX11Forwarding.checked = profile.x11Forwarding || false;
    dom.optStrictHostOff.checked = profile.strictHostOff || false;
    dom.optKeepAlive.checked = profile.keepAlive || false;
    dom.optIpv4.checked = profile.ipv4 || false;
    dom.optIpv6.checked = profile.ipv6 || false;
    dom.optScpRecursive.checked = profile.scpRecursive || false;
    dom.optScpLegacy.checked = profile.scpLegacy || false;
    dom.connExtraOptions.value = profile.extraOptions || '';

    const cfEnabled = !!profile.cloudflareAccess;
    dom.cfAccessEnabled.checked = cfEnabled;
    dom.cfAccessBody.classList.toggle('hidden', !cfEnabled);
    dom.cfPathInput.value = profile.cloudflaredPath || '';
    if (cfEnabled) {
      // Re-run detection so status reflects current binary state
      runCloudflaredDetect(profile.cloudflaredPath || null);
    } else {
      setCfStatus('idle');
    }

    // Jump Host
    const proxyOn = !!profile.proxyEnabled;
    dom.proxyEnabled.checked = proxyOn;
    dom.proxyBody.classList.toggle('hidden', !proxyOn);
    dom.proxyHost.value          = profile.proxyHost     || '';
    dom.proxyPort.value          = profile.proxyPort     || '';
    dom.proxyUsername.value      = profile.proxyUsername || '';
    dom.proxyPemFile.value       = profile.proxyPemFile  || '';
    dom.proxyPasswordInput.value = profile.proxyPassword || '';
    setProxyAuthType(profile.proxyAuthType || 'none');
    state.currentPortForwards = (profile.portForwards || []).map(r => ({ ...r }));
    renderPfRules();

    if (profile.sshMode === 'scp') {
      setSCPDirection(profile.direction || 'upload');
      dom.connSCPLocal.value = profile.localPath || '';
      dom.connSCPRemote.value = profile.remotePath || '';
    }
  }

  dom.connTelnetOptions.value = profile.telnetOptions || '';
  dom.connFTPOptions.value = profile.ftpOptions || '';

  if (profile.protocol === 'serial') {
    dom.serialBaud.value = profile.baudRate || '115200';
    dom.serialDatabits.value = profile.dataBits || '8';
    dom.serialStopbits.value = profile.stopBits || '1';
    dom.serialParity.value = profile.parity || 'none';
    dom.serialFlow.value = profile.flowControl || 'none';
    // Port list will be populated by updateProtocolSections → populateSerialPorts
    // then we select the saved port once the list loads
    window.terminalAPI.listSerialPorts().then((ports) => {
      dom.serialPort.innerHTML = serialPortOptionsHtml(ports, profile.serialPort);
    }).catch(() => {});
  }

  // Load actions for this profile
  state.currentActions = Array.isArray(profile.actions) ? profile.actions.map(a => ({ ...a })) : [];
  state.editingActionId = null;
  dom.actionEditor.classList.add('hidden');
  renderActionsList();

  updateProtocolSections();
  setSaveButtonMode('close');
}

// ===== Profile Management =====

async function loadProfiles() {
  // labs-ui.js: null when a lab switch overtook this load (never show one lab's
  // devices under another); [] while the selected lab is offline.
  const profiles = typeof loadLabProfiles === 'function' ? await loadLabProfiles() : await window.terminalAPI.loadProfiles();
  if (!profiles) return;
  state.profiles = profiles;
  renderProfilesList();
  renderSidebarTagFilters();
  renderSidebarHosts();
}

async function saveAllProfiles() {
  await window.terminalAPI.saveProfiles(state.profiles);
  renderSidebarTagFilters();
  renderSidebarHosts();
  // Live-sync: push updated profile data to any open tabs so the context
  // menu reflects new/changed actions immediately without reconnecting.
  state.tabs.forEach(tab => {
    if (!tab.connectionProfile?.id) return;
    const updated = state.profiles.find(p => p.id === tab.connectionProfile.id);
    if (updated) tab.connectionProfile = { ...updated };
  });
}

/** A connection-manager row; every profile field is escaped, protocol and sshMode allowlisted. */
function profileItemHtml(profile) {
  const proto = safeProtocol(profile.protocol);
  const mode = safeSshMode(profile.sshMode);
  const modeBadge = proto === 'ssh' && mode !== 'terminal'
    ? `<span class="profile-mode-badge ${mode}">${mode.toUpperCase()}</span>` : '';
  return `
      <div class="profile-icon ${proto}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 2H3a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1V3a1 1 0 0 0-1-1z"></path>
          <circle cx="7" cy="7" r="1" fill="currentColor"></circle>
        </svg>
      </div>
      <div class="profile-item-info">
        <span class="profile-name">${escapeHtml(profile.name)}</span>
        <span class="profile-host">${escapeHtml(profile.username ? profile.username + '@' : '')}${escapeHtml(profile.host)}${profile.port ? ':' + escapeHtml(String(profile.port)) : ''}</span>
      </div>
      <div class="host-tags">${tagDotsHtml(profile.tags)}</div>
      ${modeBadge}
    `;
}

function renderProfilesList() {
  const filter = dom.filterProtocol.value;
  const searchTerm = (dom.profilesSearchInput.value || '').toLowerCase().trim();

  // Exclude built-in hidden profiles from the connection manager list
  let profiles = state.profiles.filter((p) => p.id !== LOCAL_PROFILE_ID);

  if (filter === 'ssh') {
    profiles = profiles.filter((p) => p.protocol === 'ssh');
  } else if (filter !== 'all') {
    profiles = profiles.filter((p) => p.protocol === filter);
  }

  if (searchTerm) {
    profiles = profiles.filter((p) =>
      (p.name || '').toLowerCase().includes(searchTerm) ||
      (p.host || '').toLowerCase().includes(searchTerm) ||
      (p.username || '').toLowerCase().includes(searchTerm)
    );
  }

  dom.profilesList.innerHTML = '';

  if (profiles.length === 0) {
    dom.profilesList.innerHTML = `
      <div class="profiles-empty">
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M21 2H3a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1V3a1 1 0 0 0-1-1z"></path>
          <circle cx="7" cy="7" r="1" fill="currentColor"></circle>
        </svg>
        ${searchTerm ? 'No matching hosts' : 'No saved hosts yet'}
      </div>
    `;
    return;
  }

  profiles.forEach((profile) => {
    const item = document.createElement('div');
    item.className = 'profile-item';
    if (state.editingProfileId === profile.id) {
      item.classList.add('selected');
    }
    item.dataset.profileId = profile.id;

    item.innerHTML = profileItemHtml(profile);

    item.addEventListener('click', () => selectProfile(profile));
    item.addEventListener('dblclick', () => {
      selectProfile(profile);
      connectFromForm();
    });

    dom.profilesList.appendChild(item);
  });
}

function selectProfile(profile) {
  state.editingProfileId = profile.id;
  populateForm(profile);
  dom.btnDeleteProfile.classList.remove('hidden');
  renderProfilesList();
}

const SAVE_BTN_SAVE_HTML  = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline></svg> Save';
const SAVE_BTN_SAVED_HTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg> Saved';
const SAVE_BTN_CLOSE_HTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg> Close';

let _savedFlashTimer = null;

function setSaveButtonMode(mode) {
  const btn = dom.btnSaveProfile;
  if (!btn) return;
  if (_savedFlashTimer) { clearTimeout(_savedFlashTimer); _savedFlashTimer = null; }
  if (mode === 'saved') {
    btn.dataset.mode = 'close';
    btn.innerHTML = SAVE_BTN_SAVED_HTML;
    btn.style.cssText = 'background:var(--green,#a6e3a1);color:#1e1e2e;border-color:var(--green,#a6e3a1);';
    _savedFlashTimer = setTimeout(() => setSaveButtonMode('close'), 2000);
  } else if (mode === 'close') {
    btn.dataset.mode = 'close';
    btn.innerHTML = SAVE_BTN_CLOSE_HTML;
    btn.style.cssText = 'opacity:0.7;';
  } else {
    btn.dataset.mode = 'save';
    btn.innerHTML = SAVE_BTN_SAVE_HTML;
    btn.style.cssText = '';
  }
}

function saveCurrentProfile() {
  const formData = getFormData();

  const isSerial = formData.protocol === 'serial';
  if (!formData.name || (!isSerial && !formData.host)) {
    alert(isSerial
      ? 'Please fill in at least the label field.'
      : 'Please fill in at least the label and hostname fields.');
    return;
  }
  if (isSerial && !formData.serialPort) {
    alert('Please select a serial port.');
    return;
  }

  if (state.editingProfileId) {
    const index = state.profiles.findIndex((p) => p.id === state.editingProfileId);
    if (index !== -1) {
      // MERGE over the stored profile, never replace it. getFormData() only
      // knows about fields the form renders, so replacing dropped everything
      // else — most visibly aiEnabled, which is set by the sidebar AI toggle
      // and has no form control, so every edit silently revoked AI/MCP access.
      state.profiles[index] = {
        ...state.profiles[index],
        ...formData,
        id: state.editingProfileId,
      };
    }
  } else {
    const id = Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
    state.profiles.push({ ...formData, id });
    state.editingProfileId = id;
  }

  saveAllProfiles();
  renderProfilesList();
  dom.btnDeleteProfile.classList.remove('hidden');

  setSaveButtonMode('saved');
}

function deleteCurrentProfile() {
  if (!state.editingProfileId) return;

  const confirmed = confirm('Delete this connection profile?');
  if (!confirmed) return;

  state.profiles = state.profiles.filter((p) => p.id !== state.editingProfileId);
  saveAllProfiles();
  resetConnectionForm();
  renderProfilesList();
}

async function connectFromForm() {
  const formData = getFormData();

  if (formData.protocol === 'serial') {
    if (!formData.serialPort) {
      alert('Please select a serial port.');
      return;
    }
  } else if (!formData.host) {
    alert('Please enter a hostname.');
    return;
  }

  // Capture before closeConnectionManager() resets state
  const isUnsaved = !state.editingProfileId;

  // If pasted key text, save to temp file and use as pemFile
  if (formData.pemText) {
    const tempPath = await window.terminalAPI.saveTempKey(formData.pemText);
    formData.pemFile = tempPath;
  }

  closeConnectionManager();
  removeEmptyState();

  const tabName = formData.name || formData.serialPort || formData.host;

  let tabProtocol = formData.protocol;
  if (formData.protocol === 'ssh' && formData.sshMode) {
    tabProtocol = formData.sshMode === 'terminal' ? 'ssh' : formData.sshMode;
  }

  await createTab({
    protocol: tabProtocol,
    name: tabName,
    host: formData.host,
    connectionProfile: formData,
  });

  // Offer to save if the user connected without saving the profile first
  if (isUnsaved) {
    const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
    if (activeTab?.pane) showSaveConnectionBanner(activeTab.pane, formData);
  }
}

// ===== Save-Connection Banner =====

// ===== Finder "Open in Prateek-Term" handler =====

async function openLocalFolderTab(folderPath) {
  removeEmptyState();
  const name = folderPath.split('/').filter(Boolean).pop() || 'Terminal';
  await createTab({ protocol: 'local', name, cwd: folderPath });
}

function showSaveConnectionBanner(pane, formData) {
  // One banner at a time per pane
  pane.querySelector('.save-connection-banner')?.remove();

  const banner = document.createElement('div');
  banner.className = 'save-connection-banner';
  banner.innerHTML = `
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
      <polyline points="17 21 17 13 7 13 7 21"></polyline>
      <polyline points="7 3 7 8 15 8"></polyline>
    </svg>
    <span>Save this connection?</span>
    <button class="save-banner-btn-save">Save</button>
    <button class="save-banner-btn-dismiss" title="Dismiss">&#x2715;</button>
  `;

  let autoTimer = setTimeout(() => banner.remove(), 12000);

  banner.querySelector('.save-banner-btn-save').addEventListener('click', () => {
    clearTimeout(autoTimer);
    saveConnectionFromBanner(formData, banner);
  });

  banner.querySelector('.save-banner-btn-dismiss').addEventListener('click', () => {
    clearTimeout(autoTimer);
    banner.remove();
  });

  pane.appendChild(banner);
}

function saveConnectionFromBanner(formData, banner) {
  const profile = {
    ...formData,
    name: formData.name || formData.host,
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
  };

  state.profiles.push(profile);
  saveAllProfiles();
  renderProfilesList();
  renderSidebarHosts();

  // Swap banner content to confirmation
  banner.innerHTML = `
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <polyline points="20 6 9 17 4 12"></polyline>
    </svg>
    <span>Saved to Hosts</span>
  `;
  banner.classList.add('save-connection-banner--saved');
  setTimeout(() => banner.remove(), 2000);
}

// ===== Actions (per-profile custom commands) =====

/** One action row; actions are profile data, so name and id are escaped. */
function actionRowHtml(action) {
  return `
      <span class="action-item-name" title="${escapeHtml(action.name)}">${escapeHtml(action.name)}</span>
      <button type="button" class="action-item-edit"   data-id="${escapeHtml(action.id)}" title="Edit action">✎</button>
      <button type="button" class="action-item-delete" data-id="${escapeHtml(action.id)}" title="Delete action">✕</button>
    `;
}

function renderActionsList() {
  dom.actionsList.innerHTML = '';
  state.currentActions.forEach(action => {
    const row = document.createElement('div');
    row.className = 'action-item';
    row.innerHTML = actionRowHtml(action);
    row.querySelector('.action-item-edit').addEventListener('click', () => openActionEditor(action.id));
    row.querySelector('.action-item-delete').addEventListener('click', () => deleteAction(action.id));
    dom.actionsList.appendChild(row);
  });
}

function openActionEditor(id = null) {
  state.editingActionId = id;
  const action = id ? state.currentActions.find(a => a.id === id) : null;
  dom.actionNameInput.value    = action ? action.name   : '';
  dom.actionScriptInput.value  = action ? action.script : '';
  dom.actionEditor.classList.remove('hidden');
  dom.actionNameInput.focus();
}

function saveAction() {
  const name   = dom.actionNameInput.value.trim().slice(0, 20);
  const script = dom.actionScriptInput.value;
  if (!name) { dom.actionNameInput.focus(); return; }

  if (state.editingActionId) {
    const idx = state.currentActions.findIndex(a => a.id === state.editingActionId);
    if (idx !== -1) {
      state.currentActions[idx] = { ...state.currentActions[idx], name, script };
    }
  } else {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    state.currentActions = [...state.currentActions, { id, name, script }];
  }
  state.editingActionId = null;
  dom.actionEditor.classList.add('hidden');
  renderActionsList();
}

function deleteAction(id) {
  // If deleting the action currently being edited, close editor first
  if (state.editingActionId === id) {
    state.editingActionId = null;
    dom.actionEditor.classList.add('hidden');
  }
  state.currentActions = state.currentActions.filter(a => a.id !== id);
  renderActionsList();
}

// ===== Utility =====

/** Text for HTML, in element content or a quoted attribute (quotes are escaped too). null/undefined -> ''. */
function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** A profile's protocol as a class name / group key: a known one, else 'ssh'. */
function safeProtocol(protocol) {
  return PROFILE_PROTOCOLS.has(protocol) ? protocol : 'ssh';
}

/** A profile's SSH mode as a class name: a known one, else 'terminal'. */
function safeSshMode(mode) {
  return SSH_MODES.has(mode) ? mode : 'terminal';
}

// ===== Event Listeners =====

/** The port <option>s for a saved serial profile; the saved port is profile data (escaped). */
function serialPortOptionsHtml(ports, savedPort) {
  if (!ports.length) return `<option value="${escapeHtml(savedPort || '')}">${escapeHtml(savedPort || 'No ports found')}</option>`;
  return ports.map((p) => {
    const label = p.manufacturer ? `${escapeHtml(p.path)} — ${escapeHtml(p.manufacturer)}` : escapeHtml(p.path);
    return `<option value="${escapeHtml(p.path)}"${p.path === savedPort ? ' selected' : ''}>${label}</option>`;
  }).join('');
}

async function populateSerialPorts() {
  const sel = dom.serialPort;
  sel.innerHTML = '<option value="">Scanning…</option>';
  try {
    const ports = await window.terminalAPI.listSerialPorts();
    if (ports.length === 0) {
      sel.innerHTML = '<option value="">No serial ports found</option>';
    } else {
      sel.innerHTML = ports.map((p) => {
        const label = p.manufacturer ? `${escapeHtml(p.path)} — ${escapeHtml(p.manufacturer)}` : escapeHtml(p.path);
        return `<option value="${escapeHtml(p.path)}">${label}</option>`;
      }).join('');
    }
  } catch {
    sel.innerHTML = '<option value="">Error listing ports</option>';
  }
}

// ── Auto-update banner ────────────────────────────────────────────────────────

let _pendingUpdateUrl = null;

function setupUpdateBanner() {
  window.terminalAPI.onUpdateAvailable(({ version, url, prerelease }) => {
    _pendingUpdateUrl = url;
    dom.updateBannerText.textContent = `Prateek-Term v${version} is available`;
    dom.updateBannerChannel.textContent = prerelease ? 'RC / Pre-release' : 'Stable';
    dom.updateBanner.classList.remove('hidden');
    dom.updateBanner.classList.toggle('prerelease', !!prerelease);
  });

  dom.updateDownloadBtn.addEventListener('click', () => {
    if (_pendingUpdateUrl) window.terminalAPI.openUpdateUrl(_pendingUpdateUrl);
  });

  dom.updateDismissBtn.addEventListener('click', () => {
    dom.updateBanner.classList.add('hidden');
  });
}

// Startup self-check: probe the external CLI tools the app shells out to and
// highlight any that are missing (e.g. sshpass for password jump-hosts) with a
// dismissible banner + expandable install instructions. Best-effort — a failed
// check never blocks startup.
async function setupDependencyBanner() {
  if (!dom.depsBanner) return;
  let res;
  try { res = await window.terminalAPI.checkDependencies(); } catch { return; }
  // Back-compat: older main processes returned a bare array of dependencies.
  const deps   = Array.isArray(res) ? res : (res && res.dependencies) || [];
  const issues = (res && res.issues) || [];

  // relevant === false means nothing in this setup uses the tool, so its
  // absence is not a problem worth a banner. Older main processes omit the
  // field entirely, hence the !== false rather than a truthy check.
  const used     = deps.filter((d) => d.relevant !== false);
  const missing  = used.filter((d) => !d.found);
  const outdated = used.filter((d) => d.found && d.versionState === 'outdated');
  // Normalise everything into one list of {name, why, fix, critical} rows.
  const rows = [
    ...missing.map((d) => ({
      name: d.key, critical: !!d.required, fix: d.install, cmd: d.installCmd || null,
      why: `Not installed — ${d.purpose}`,
    })),
    ...outdated.map((d) => ({
      name: d.key, critical: false, fix: d.install, cmd: d.installCmd || null,
      why: `Version ${d.version} is too old (needs ${d.minVersion}+) — ${d.purpose}. `
         + 'Outdated versions can fail or hang instead of erroring clearly.',
    })),
    ...issues.map((i) => ({
      name: i.id.split(':')[0], critical: i.severity === 'error', fix: i.fix, why: i.detail,
    })),
  ];
  if (!rows.length) return;

  const criticalCount = rows.filter((r) => r.critical).length;
  dom.depsBanner.classList.toggle('critical', criticalCount > 0);
  const names = [...new Set(rows.map((r) => r.name))].join(', ');
  dom.depsBannerText.textContent = criticalCount
    ? `Environment problem: ${names} — connections may fail until this is fixed`
    : `Check your setup: ${names} — some features may not work`;

  dom.depsDetails.innerHTML = rows.map((r, i) => `
    <div class="dep-row">
      <span class="dep-name${r.critical ? ' req' : ''}">${escapeHtml(r.name)}</span>
      <span class="dep-purpose">${escapeHtml(r.why)}</span>
      <code class="dep-install">${escapeHtml(r.cmd || r.fix)}</code>
      ${r.cmd ? `<button class="dep-install-btn" data-row="${i}">Install</button>` : ''}
    </div>`).join('');

  // Prateek-Term is a terminal, so the honest way to run a privileged install is
  // to open a local tab with the command typed in and let the user press Enter:
  // they see exactly what runs, and sudo gets a real tty for its prompt. No
  // elevation plumbing, and nothing executes without a deliberate keypress.
  dom.depsDetails.querySelectorAll('.dep-install-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const row = rows[Number(btn.dataset.row)];
      if (!row || !row.cmd) return;
      btn.disabled = true;
      btn.textContent = 'Opening…';
      try {
        const tab = await createTab({ connectionProfile: { protocol: 'local', name: `Install ${row.name}` } });
        // Give the shell a moment to draw its first prompt, then type the
        // command WITHOUT a newline.
        setTimeout(() => {
          if (tab && tab.ptyId) window.terminalAPI.sendInput(tab.ptyId, row.cmd);
        }, 600);
      } finally {
        btn.textContent = 'Install';
        btn.disabled = false;
      }
    });
  });

  dom.depsDetailsBtn.addEventListener('click', () => {
    dom.depsDetails.classList.toggle('hidden');
  });
  dom.depsDismissBtn.addEventListener('click', () => {
    dom.depsBanner.classList.add('hidden');
    dom.depsDetails.classList.add('hidden');
  });

  dom.depsBanner.classList.remove('hidden');
}

// ─────────────────────────────────────────────────────────────────────────────

function setupEventListeners() {
  // New tab
  dom.btnNewTab.addEventListener('click', () => {
    removeEmptyState();
    createTab();
  });

  // Sidebar toggle
  dom.btnToggleSidebar.addEventListener('click', toggleSidebar);
  if (dom.btnSidebarCollapse) dom.btnSidebarCollapse.addEventListener('click', toggleSidebar);
  if (dom.btnSidebarExpand)   dom.btnSidebarExpand.addEventListener('click', toggleSidebar);

  // Sidebar add button
  dom.btnSidebarAdd.addEventListener('click', openConnectionManager);

  // Sidebar search
  dom.sidebarSearchInput.addEventListener('input', renderSidebarHosts);

  // Help
  document.getElementById('btn-help').addEventListener('click', () => window.terminalAPI.openHelp());

  // Settings
  document.getElementById('btn-settings').addEventListener('click', openSettings);
  document.getElementById('settings-modal-close').addEventListener('click', closeSettings);
  document.getElementById('btn-settings-cancel').addEventListener('click', closeSettings);
  document.getElementById('settings-modal').querySelector('.modal-backdrop').addEventListener('click', closeSettings);
  document.getElementById('btn-settings-save').addEventListener('click', saveSettings);
  document.getElementById('btn-choose-path').addEventListener('click', chooseProfilesPath);

  // Default terminal button
  document.getElementById('btn-set-default-terminal').addEventListener('click', async () => {
    const btn    = document.getElementById('btn-set-default-terminal');
    const status = document.getElementById('default-terminal-status');
    const label  = btn.textContent; // platform-appropriate label set by applyPlatformUI
    btn.disabled    = true;
    btn.textContent = 'Setting…';
    try {
      const res = await window.terminalAPI.setDefaultTerminal();
      if (res.ok) {
        // On macOS 12+ the system dialog handles confirmation;
        // re-check status after a short delay to reflect the change.
        setTimeout(refreshDefaultTerminalStatus, 1500);
      } else {
        status.textContent = res.error || 'Failed to set default terminal';
        status.className   = 'settings-default-term-status not-default';
        btn.disabled       = false;
        btn.textContent    = label;
      }
    } catch (e) {
      status.textContent = e.message;
      status.className   = 'settings-default-term-status not-default';
      btn.disabled       = false;
      btn.textContent    = label;
    }
  });
  document.getElementById('btn-import-ssh').addEventListener('click', importSSHConfig);
  document.getElementById('btn-import-json').addEventListener('click', importJSON);
  document.getElementById('btn-export-ssh').addEventListener('click', exportSSHConfig);
  document.getElementById('btn-export-json').addEventListener('click', exportJSON);

  // Debug logging toggle
  const debugToggle = document.getElementById('toggle-debug-logging');
  if (debugToggle) {
    debugToggle.addEventListener('change', () => {
      settingsState.debugLogging = debugToggle.checked;
      const panel = document.getElementById('debug-log-panel');
      if (panel) {
        panel.classList.toggle('hidden', !debugToggle.checked);
        if (debugToggle.checked) loadDebugLog();
      }
    });
  }
  document.getElementById('btn-debug-refresh')?.addEventListener('click', loadDebugLog);
  document.getElementById('btn-debug-copy')?.addEventListener('click', async () => {
    const content = document.getElementById('debug-log-content');
    if (content && content.textContent) {
      await navigator.clipboard.writeText(content.textContent);
      const btn = document.getElementById('btn-debug-copy');
      const orig = btn.textContent;
      btn.textContent = 'Copied!';
      setTimeout(() => { btn.textContent = orig; }, 1500);
    }
  });
  document.getElementById('btn-debug-rotate-now')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-debug-rotate-now');
    if (btn) { btn.disabled = true; btn.textContent = 'Rotating…'; }
    await window.terminalAPI.debugRotateLog?.();
    await loadDebugLog();
    if (btn) { btn.disabled = false; btn.textContent = 'Rotate Now'; }
  });
  document.getElementById('btn-debug-show-file')?.addEventListener('click', () => {
    window.terminalAPI.debugOpenLogFolder();
    const btn = document.getElementById('btn-debug-show-file');
    if (btn) {
      const orig = btn.textContent;
      btn.textContent = 'Opened in Finder ✓';
      setTimeout(() => { btn.textContent = orig; }, 2000);
    }
  });
  document.getElementById('btn-debug-clear')?.addEventListener('click', async () => {
    window.terminalAPI.debugClearLog();
    await loadDebugLog();
  });

  // MCP enable/disable toggle
  const mcpToggle = document.getElementById('toggle-mcp-enabled');
  if (mcpToggle) {
    mcpToggle.addEventListener('change', () => {
      settingsState.mcpEnabled = mcpToggle.checked;
      settingsState.mcpPort    = parseInt(document.getElementById('settings-mcp-port')?.value || String(DEFAULT_MCP_PORT), 10) || DEFAULT_MCP_PORT;
      updateMcpStatusBadge(settingsState.mcpEnabled);
    });
  }
  document.getElementById('settings-mcp-port')?.addEventListener('change', (e) => {
    settingsState.mcpPort = parseInt(e.target.value, 10) || DEFAULT_MCP_PORT;
  });
  document.getElementById('btn-mcp-copy-config')?.addEventListener('click', copyMcpConfig);
  document.getElementById('btn-mcp-register')?.addEventListener('click', registerMcpClients);

  // Settings sidebar tab switching
  document.querySelectorAll('.settings-nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.settings-nav-item').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.settings-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      const panel = document.getElementById(`settings-tab-${btn.dataset.tab}`);
      if (panel) panel.classList.add('active');
    });
  });

  // Connection manager
  dom.btnConnectionManager.addEventListener('click', openConnectionManager);
  dom.modalClose.addEventListener('click', closeConnectionManager);
  dom.connectionModal.querySelector('.modal-backdrop').addEventListener('click', closeConnectionManager);

  // Protocol change
  dom.connProtocol.addEventListener('change', updateProtocolSections);

  // Serial port refresh button
  document.getElementById('btn-refresh-ports').addEventListener('click', populateSerialPorts);

  // Filter profiles
  dom.filterProtocol.addEventListener('change', renderProfilesList);

  // Search profiles
  dom.profilesSearchInput.addEventListener('input', renderProfilesList);

  // New profile button
  dom.btnNewProfile.addEventListener('click', resetConnectionForm);

  // Save profile (or Close when no changes made)
  dom.btnSaveProfile.addEventListener('click', () => {
    if (dom.btnSaveProfile.dataset.mode === 'close') closeConnectionManager();
    else saveCurrentProfile();
  });

  // Switch to "Save" mode whenever the user edits any form field
  dom.connectionForm.addEventListener('input',  () => setSaveButtonMode('save'));
  dom.connectionForm.addEventListener('change', () => setSaveButtonMode('save'));

  // Delete profile
  dom.btnDeleteProfile.addEventListener('click', deleteCurrentProfile);

  // Connect form submit
  dom.connectionForm.addEventListener('submit', (e) => {
    e.preventDefault();
    connectFromForm();
  });

  // Actions
  dom.btnAddAction.addEventListener('click', () => openActionEditor(null));
  dom.btnActionSave.addEventListener('click', saveAction);
  dom.btnActionCancel.addEventListener('click', () => {
    state.editingActionId = null;
    dom.actionEditor.classList.add('hidden');
  });
  dom.btnImportActions.addEventListener('click', importActions);
  dom.btnExportActions.addEventListener('click', exportActions);

  // Tags
  dom.btnAddTag.addEventListener('click', addTag);
  dom.connTagInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTag();
    } else if (e.key === 'Escape') {
      hideTagSuggestions();
    }
  });
  dom.connTagInput.addEventListener('input', () => {
    const val = dom.connTagInput.value.trim();
    if (val.length > 0) {
      showTagSuggestions(val);
    } else {
      // Show all existing tags when field is empty but focused
      showTagSuggestions('');
    }
  });
  dom.connTagInput.addEventListener('focus', () => {
    showTagSuggestions(dom.connTagInput.value.trim());
  });
  dom.connTagInput.addEventListener('blur', () => {
    // Small delay so mousedown on a suggestion fires first
    setTimeout(hideTagSuggestions, 150);
  });

  // Key mode toggle (file / paste)
  document.querySelectorAll('.key-toggle-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setKeyMode(btn.dataset.keymode);
    });
  });

  // Auth type selector. MUST exclude the jump-host buttons: all six share
  // .auth-type-btn, and an unscoped selector bound this handler to the proxy
  // ones too. Clicking "Jump Host Auth -> Password" then ran
  // setAuthType(btn.dataset.auth) with dataset.auth === undefined, so
  // state.authType became undefined and the next save wrote
  //   authType: undefined  (JSON.stringify omits it entirely)
  //   password: null       (the `=== 'password'` test failed)
  // silently destroying the saved device password.
  document.querySelectorAll('.auth-type-btn[data-auth]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setAuthType(btn.dataset.auth);
      setSaveButtonMode('save');
    });
  });

  // Password visibility toggle
  dom.btnTogglePassword.addEventListener('click', () => {
    const isPassword = dom.connPassword.type === 'password';
    dom.connPassword.type = isPassword ? 'text' : 'password';
  });

  // SSH Mode selector
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setSSHMode(btn.dataset.mode);
      setSaveButtonMode('save');
    });
  });

  // SCP Direction selector
  document.querySelectorAll('.direction-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setSCPDirection(btn.dataset.direction);
    });
  });

  // Browse PEM file
  dom.btnBrowsePem.addEventListener('click', async () => {
    const filePath = await window.terminalAPI.openFileDialog({
      title: 'Select Identity File',
      filters: [
        { name: 'Key Files', extensions: ['pem', 'key', 'pub', 'ppk'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (filePath) {
      dom.connPem.value = filePath;
      setSaveButtonMode('save');
    }
  });

  // Clear PEM
  dom.btnClearPem.addEventListener('click', () => {
    dom.connPem.value = '';
    setSaveButtonMode('save');
  });

  // Browse local path (SCP)
  dom.btnBrowseLocal.addEventListener('click', async () => {
    const dirPath = await window.terminalAPI.selectDirectoryDialog({
      title: 'Select Local Path',
    });
    if (dirPath) {
      dom.connSCPLocal.value = dirPath;
      setSaveButtonMode('save');
    }
  });


  // IPv4/IPv6 mutual exclusion
  dom.optIpv4.addEventListener('change', () => {
    if (dom.optIpv4.checked) dom.optIpv6.checked = false;
  });

  dom.optIpv6.addEventListener('change', () => {
    if (dom.optIpv6.checked) dom.optIpv4.checked = false;
  });

  // Cloudflare Access checkbox
  dom.cfAccessEnabled.addEventListener('change', () => {
    const enabled = dom.cfAccessEnabled.checked;
    dom.cfAccessBody.classList.toggle('hidden', !enabled);
    if (enabled) {
      runCloudflaredDetect(dom.cfPathInput.value.trim() || null);
      // Auto-add 'cloudflare' tag when the checkbox is first enabled
      if (!state.currentTags.some(t => t.name === 'cloudflare')) {
        state.currentTags.push({ name: 'cloudflare', color: '#F6821F' });
        renderFormTags();
      }
    } else {
      setCfStatus('idle');
    }
  });

  // Manual re-detect button
  dom.btnCfDetect.addEventListener('click', () => {
    runCloudflaredDetect(dom.cfPathInput.value.trim() || null);
  });

  // Jump Host toggle
  dom.proxyEnabled.addEventListener('change', () => {
    dom.proxyBody.classList.toggle('hidden', !dom.proxyEnabled.checked);
  });

  // Jump Host auth-type buttons (data-proxy-auth distinguishes from main auth buttons)
  document.querySelectorAll('.auth-type-btn[data-proxy-auth]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setProxyAuthType(btn.dataset.proxyAuth);
      setSaveButtonMode('save');
    });
  });

  // Browse jump host key file
  dom.btnBrowseProxyPem.addEventListener('click', async () => {
    const filePath = await window.terminalAPI.openFileDialog({
      title: 'Select Jump Host Identity File',
      filters: [
        { name: 'Key Files', extensions: ['pem', 'key', 'pub', 'ppk'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (filePath) {
      dom.proxyPemFile.value = filePath;
      setSaveButtonMode('save');
    }
  });

  dom.btnClearProxyPem.addEventListener('click', () => {
    dom.proxyPemFile.value = '';
    setSaveButtonMode('save');
  });

  // Show/hide jump host password
  dom.btnToggleProxyPassword.addEventListener('click', () => {
    dom.proxyPasswordInput.type = dom.proxyPasswordInput.type === 'password' ? 'text' : 'password';
  });

  // Open Chrome with SOCKS5 proxy pre-configured
  dom.btnOpenChromeProxy.addEventListener('click', async () => {
    const port = parseInt(dom.btnOpenChromeProxy.dataset.port, 10);
    if (!port) return;
    const filterMode = dom.btnOpenChromeProxy.dataset.filterMode || 'none';
    const filterList = dom.btnOpenChromeProxy.dataset.filterList || '';
    try {
      await window.terminalAPI.openChromeWithProxy(port, filterMode, filterList);
    } catch (e) {
      // Chrome might not be installed — show brief inline error
      dom.btnOpenChromeProxy.textContent = 'Chrome not found';
      setTimeout(() => {
        dom.btnOpenChromeProxy.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right:4px;vertical-align:middle;"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>Launch Chrome via this proxy';
      }, 2500);
    }
  });

  // Port forwarding — add new rule
  dom.btnAddPfRule.addEventListener('click', () => {
    state.currentPortForwards.push({
      id: 'pf_' + Math.random().toString(36).slice(2, 9),
      enabled: true,
      type: 'dynamic',
      localPort: null,
      remoteHost: '',
      remotePort: null,
      proxyFilterMode: 'none',
      proxyFilterList: '',
    });
    renderPfRules();
    setSaveButtonMode('save');
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 't') {
      e.preventDefault();
      removeEmptyState();
      createTab();
    }

    if ((e.metaKey || e.ctrlKey) && e.key === 'w') {
      e.preventDefault();
      if (state.activeTabId) {
        closeTab(state.activeTabId);
      }
    }

    if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
      e.preventDefault();
      openConnectionManager();
    }

    if ((e.metaKey || e.ctrlKey) && e.key === 'b') {
      e.preventDefault();
      toggleSidebar();
    }

    if (e.key === 'Escape') {
      closeConnectionManager();
    }

    if ((e.metaKey || e.ctrlKey) && e.key === '/') {
      e.preventDefault();
      window.terminalAPI.openHelp();
    }

    if ((e.metaKey || e.ctrlKey) && e.key >= '1' && e.key <= '9') {
      e.preventDefault();
      const idx = parseInt(e.key) - 1;
      if (idx < state.tabs.length) {
        activateTab(state.tabs[idx].id);
      }
    }
  });

  // Window resize
  window.addEventListener('resize', () => {
    const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
    if (activeTab) {
      activeTab.fitAddon.fit();
      window.terminalAPI.resizeTerminal(activeTab.ptyId, activeTab.term.cols, activeTab.term.rows);
    }
  });
}

// ===== Settings =====

const DEFAULT_MCP_PORT = 29419;

let settingsState = {
  profilesPath: '',
  defaultShell: '',        // '' → follow the system default ($SHELL)
  linkBrowser: '',         // '' → follow the OS default browser
  updateChannel: 'auto',   // auto → RCs only if this build is itself an RC
  theme: 'catppuccin-mocha',
  debugLogging: false,
  mcpEnabled: false,
  mcpPort: DEFAULT_MCP_PORT,
  logRotateSizeMB: 50,
  logRotateAgeDays: 30,
  logRotateMaxFiles: 5,
};


function renderGroupsList() {
  const container = document.getElementById('groups-list-container');
  if (!container) return;

  container.innerHTML = '';
  const groups = state.groups || [];

  for (const group of groups) {
    const row = document.createElement('div');
    row.className = 'settings-group-row';

    const swatch = document.createElement('div');
    swatch.className = 'group-color-swatch';
    swatch.style.background = group.color;

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'group-name-input';
    nameInput.value = group.name;
    nameInput.dataset.groupId = group.id;
    nameInput.addEventListener('blur', () => {
      const g = state.groups.find(x => x.id === group.id);
      if (g && nameInput.value.trim()) {
        g.name = nameInput.value.trim();
        renderTabBar();
        try { window.terminalAPI.saveSessionSync(buildSessionData()); } catch { /* non-critical */ }
      }
    });

    row.appendChild(swatch);
    row.appendChild(nameInput);

    // Only allow deleting non-auto-groups
    if (!group.isAutoGroup) {
      const delBtn = document.createElement('button');
      delBtn.className = 'btn-delete-group';
      delBtn.textContent = 'Delete';
      delBtn.dataset.groupId = group.id;
      delBtn.addEventListener('click', () => deleteGroup(group.id));
      row.appendChild(delBtn);
    } else {
      const badge = document.createElement('span');
      badge.style.cssText = 'font-size:10px;color:var(--text-muted);margin-left:4px;';
      badge.textContent = 'auto';
      row.appendChild(badge);
    }

    container.appendChild(row);
  }
}


function showCreateGroupDialog() {
  const existing = document.getElementById('create-group-dialog');
  if (existing) { existing.remove(); }

  const dlg = document.createElement('div');
  dlg.id = 'create-group-dialog';
  dlg.className = 'modal-overlay';
  dlg.innerHTML = `
    <div class="modal" style="max-width:360px;">
      <h2 style="margin-bottom:16px;font-size:16px;">Create Custom Group</h2>
      <div style="margin-bottom:12px;">
        <label style="font-size:13px;color:var(--text-secondary);display:block;margin-bottom:6px;">Group Name</label>
        <input type="text" id="new-group-name" placeholder="e.g. Production Servers"
          style="width:100%;padding:8px;background:var(--bg-surface);border:1px solid var(--border-color);color:var(--text-primary);border-radius:4px;font-size:13px;">
      </div>
      <div style="margin-bottom:16px;display:flex;align-items:center;gap:10px;">
        <label style="font-size:13px;color:var(--text-secondary);">Color</label>
        <input type="color" id="new-group-color" value="#89b4fa"
          style="width:36px;height:36px;border:none;cursor:pointer;border-radius:4px;">
      </div>
      <div style="display:flex;gap:8px;justify-content:flex-end;">
        <button id="btn-save-group" class="btn btn-primary">Create</button>
        <button id="btn-cancel-group" class="btn btn-secondary">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(dlg);

  const nameInput = dlg.querySelector('#new-group-name');
  nameInput.focus();

  dlg.querySelector('#btn-save-group').addEventListener('click', () => {
    const name = nameInput.value.trim();
    if (!name) { nameInput.style.outline = '1px solid var(--accent-red)'; return; }
    const color = dlg.querySelector('#new-group-color').value;
    const newGroup = {
      id: `group-${Date.now()}`,
      name,
      protocol: null,
      isAutoGroup: false,
      color,
      isCollapsed: false,
      displayOrder: state.groups.length,
    };
    state.groups.push(newGroup);
    renderTabBar();
    try { window.terminalAPI.saveSessionSync(buildSessionData()); } catch { /* non-critical */ }
    dlg.remove();
    renderGroupsList();
  });

  dlg.querySelector('#btn-cancel-group').addEventListener('click', () => dlg.remove());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.remove(); });
}


function deleteGroup(groupId) {
  const group = state.groups.find(g => g.id === groupId);
  if (!group || group.isAutoGroup) return;  // Protect auto-groups

  const remaining = state.groups.find(g => g.id !== groupId);
  if (remaining) {
    state.tabs.filter(t => t.groupId === groupId).forEach(t => { t.groupId = remaining.id; });
  }

  state.groups = state.groups.filter(g => g.id !== groupId);
  renderTabBar();
  try { window.terminalAPI.saveSessionSync(buildSessionData()); } catch { /* non-critical */ }
  renderGroupsList();
}

// Fill the Default Shell dropdown from the shells actually installed, marking
// which one "System default" resolves to. A shell saved earlier but since
// uninstalled is kept as an option so the setting is never silently dropped.
async function populateShellPicker(current) {
  const el = document.getElementById('settings-default-shell');
  if (!el) return;
  let shells = [];
  let detected = '';
  try {
    const r = await window.terminalAPI.listShells();
    shells = (r && r.shells) || [];
    detected = (r && r.detected) || '';
  } catch { /* keep the System default option only */ }
  if (current && !shells.includes(current)) shells = [current, ...shells];
  const label = detected ? `System default (${detected})` : 'System default';
  el.innerHTML = `<option value="">${escapeHtml(label)}</option>`
    + shells.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');
  el.value = current || '';
}

/**
 * Offer only browsers actually installed on this machine. A previously-chosen
 * browser that has since been uninstalled is kept in the list (marked) rather
 * than silently reset, so the setting does not change behind the user's back —
 * main falls back to the OS default for it either way.
 */
async function populateBrowserPicker(current) {
  const el = document.getElementById('settings-link-browser');
  if (!el) return;
  let installed = [];
  try {
    const r = await window.terminalAPI.listBrowsers();
    installed = (r && r.browsers) || [];
  } catch { /* keep the System default option only */ }
  const opts = installed.map((b) => ({ id: b.id, label: b.name }));
  if (current && !opts.some((o) => o.id === current)) {
    opts.unshift({ id: current, label: `${current} (not installed)` });
  }
  el.innerHTML = '<option value="">System default</option>'
    + opts.map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.label)}</option>`).join('');
  el.value = current || '';
}

async function openSettings() {
  const modal = document.getElementById('settings-modal');
  const s = await window.terminalAPI.loadSettings();
  settingsState = {
    profilesPath: '',
    theme: 'catppuccin-mocha',
    debugLogging: false,
    mcpEnabled: false,
    mcpPort: DEFAULT_MCP_PORT,
    logRotateSizeMB: 50,
    logRotateAgeDays: 30,
    logRotateMaxFiles: 5,
    sidebarCollapsed: false,
    defaultShell: '',
    linkBrowser: '',
    updateChannel: 'auto',
    ...s,
  };
  await populateShellPicker(settingsState.defaultShell);
  await populateBrowserPicker(settingsState.linkBrowser);
  const chanEl = document.getElementById('settings-update-channel');
  if (chanEl) chanEl.value = settingsState.updateChannel || 'auto';
  // Populate rotation inputs
  const rotSizeEl     = document.getElementById('log-rotate-size');
  const rotAgeEl      = document.getElementById('log-rotate-age');
  const rotMaxEl      = document.getElementById('log-rotate-max-files');
  if (rotSizeEl) rotSizeEl.value = settingsState.logRotateSizeMB;
  if (rotAgeEl)  rotAgeEl.value  = settingsState.logRotateAgeDays;
  if (rotMaxEl)  rotMaxEl.value  = settingsState.logRotateMaxFiles;
  document.getElementById('settings-profiles-path').value = s.profilesPath || '';
  renderThemePicker(settingsState.theme);

  // Debug toggle
  const toggle = document.getElementById('toggle-debug-logging');
  if (toggle) {
    toggle.checked = !!settingsState.debugLogging;
    const panel = document.getElementById('debug-log-panel');
    if (panel) {
      panel.classList.toggle('hidden', !settingsState.debugLogging);
      if (settingsState.debugLogging) loadDebugLog();
    }
  }

  if (typeof renderLabSettings === 'function') renderLabSettings().catch(() => {});   // web: Lab tab
  // Web client only: local terminals toggle (the server enforces it; unset = on)
  const webLocalSection = document.getElementById('settings-web-local-section');
  if (webLocalSection && window.terminalAPI.isWeb) {
    webLocalSection.classList.remove('hidden');
    document.getElementById('toggle-web-local-shell').checked = settingsState.webLocalShell !== false;
  }

  // MCP toggle + port
  const mcpToggle = document.getElementById('toggle-mcp-enabled');
  const mcpPortEl = document.getElementById('settings-mcp-port');
  if (mcpToggle) {
    mcpToggle.checked = !!settingsState.mcpEnabled;
    updateMcpStatusBadge(settingsState.mcpEnabled);
  }
  if (mcpPortEl) mcpPortEl.value = settingsState.mcpPort || DEFAULT_MCP_PORT;

  setSettingsStatus('');
  modal.classList.remove('hidden');

  // Default terminal status badge
  refreshDefaultTerminalStatus();

  
  renderGroupsList();
  const autoGroupToggle = document.getElementById('settings-auto-group');
  if (autoGroupToggle) {
    autoGroupToggle.checked = state.settings.autoGroupByProtocol !== false;
    // Remove previous listener to avoid stacking
    autoGroupToggle.replaceWith(autoGroupToggle.cloneNode(true));
    const freshToggle = document.getElementById('settings-auto-group');
    if (freshToggle) {
      freshToggle.checked = state.settings.autoGroupByProtocol !== false;
      freshToggle.addEventListener('change', () => {
        state.settings.autoGroupByProtocol = freshToggle.checked;
        if (!freshToggle.checked) {
          // Flatten to single group
          if (!state.groups.find(g => g.id === 'group-other')) {
            state.groups = [{ id: 'group-other', name: 'Tabs', protocol: null, isAutoGroup: false, color: '#6c7086', isCollapsed: false, displayOrder: 0 }];
          }
          state.tabs.forEach(t => { t.groupId = 'group-other'; });
        } else {
          // Re-apply auto-grouping (tag-aware)
          state.tabs.forEach(t => { t.groupId = deriveGroupId(t.protocol, t.connectionProfile); });
          state.groups = buildGroupsFromTabs(state.tabs);
        }
        renderTabBar();
        try { window.terminalAPI.saveSessionSync(buildSessionData()); } catch { /* non-critical */ }
        renderGroupsList();
      });
    }
  }

  const createGroupBtn = document.getElementById('btn-create-group');
  if (createGroupBtn) {
    createGroupBtn.replaceWith(createGroupBtn.cloneNode(true));
    document.getElementById('btn-create-group').addEventListener('click', showCreateGroupDialog);
  }
}

async function refreshDefaultTerminalStatus() {
  const btn    = document.getElementById('btn-set-default-terminal');
  const status = document.getElementById('default-terminal-status');
  if (!btn || !status) return;

  const plat = (window.terminalAPI && window.terminalAPI.platform) || 'darwin';
  const COPY = {
    darwin: { on: '✓ Already the default terminal', onBtn: 'Default Terminal', offBtn: 'Set as Default Terminal' },
    win32:  { on: '✓ Added to the Explorer menu',   onBtn: 'Installed ✓',      offBtn: 'Add to Explorer menu' },
    linux:  { on: '✓ Registered with the desktop',  onBtn: 'Installed ✓',      offBtn: 'Register with desktop' },
  }[plat] || { on: '✓ Installed', onBtn: 'Installed ✓', offBtn: 'Install integration' };

  try {
    const res = await window.terminalAPI.isDefaultTerminal();
    if (res.isDefault) {
      status.textContent = COPY.on;
      status.className   = 'settings-default-term-status is-default';
      btn.disabled       = true;
      btn.textContent    = COPY.onBtn;
    } else if (!res.nativeAvailable) {
      // macOS only — the LaunchServices addon wasn't compiled.
      status.textContent = 'Native addon not compiled (run: npm run rebuild:native)';
      status.className   = 'settings-default-term-status not-default';
      btn.disabled       = true;
    } else {
      status.textContent = res.currentBundleId ? `Current: ${res.currentBundleId}` : '';
      status.className   = 'settings-default-term-status not-default';
      btn.disabled       = false;
      btn.textContent    = COPY.offBtn;
    }
  } catch (e) {
    status.textContent = '';
  }
}

function renderThemePicker(selectedId) {
  const grid = document.getElementById('theme-picker-grid');
  if (!grid) return;
  grid.innerHTML = '';
  Object.entries(THEMES).forEach(([id, theme]) => {
    const card = document.createElement('div');
    card.className = 'theme-card' + (id === selectedId ? ' theme-card--active' : '');
    card.dataset.themeId = id;

    const preview = document.createElement('div');
    preview.className = 'theme-card-preview';
    theme.swatch.forEach((color) => {
      const dot = document.createElement('span');
      dot.className = 'theme-swatch-dot';
      dot.style.background = color;
      preview.appendChild(dot);
    });

    const label = document.createElement('span');
    label.className = 'theme-card-label';
    label.textContent = theme.label;

    if (!theme.dark) {
      const badge = document.createElement('span');
      badge.className = 'theme-light-badge';
      badge.textContent = 'Light';
      label.appendChild(badge);
    }

    card.appendChild(preview);
    card.appendChild(label);

    card.addEventListener('click', () => {
      grid.querySelectorAll('.theme-card').forEach(c => c.classList.remove('theme-card--active'));
      card.classList.add('theme-card--active');
      settingsState.theme = id;
      applyTheme(id); // live preview
    });

    grid.appendChild(card);
  });
}

function closeSettings() {
  document.getElementById('settings-modal').classList.add('hidden');
}

function setSettingsStatus(msg, isError = false) {
  const el = document.getElementById('settings-status');
  el.textContent = msg;
  el.className = 'settings-status' + (isError ? ' error' : '');
}

async function updateMcpServerInfo() {
  // Which server file clients launch and whether it is this build's. Independent of whether
  // the bridge is enabled — it describes a file on disk, so it shows either way.
  const el = document.getElementById('mcp-server-info');
  if (!el) return;
  try {
    const status = await window.terminalAPI.mcpStatus();
    el.textContent = status.server ? status.server.summary : '';
  } catch {
    el.textContent = '';
  }
}

async function updateMcpStatusBadge(enabled) {
  updateMcpServerInfo();
  const badge = document.getElementById('mcp-status-badge');
  if (!badge) return;
  if (!enabled) {
    badge.textContent = 'Disabled';
    badge.className = 'mcp-status-badge mcp-status-badge--off';
    return;
  }
  try {
    const status = await window.terminalAPI.mcpStatus();
    badge.textContent = status.running ? `Active on :${status.port}` : 'Starting…';
    badge.className = 'mcp-status-badge mcp-status-badge--on';
  } catch {
    badge.textContent = 'Error';
    badge.className = 'mcp-status-badge mcp-status-badge--off';
  }
}

async function copyMcpConfig() {
  // Resolve command + server path from the main process so the snippet is
  // correct on every OS (never hardcode a macOS .app path).
  const entry = await window.terminalAPI.mcpGetConfig();
  const config = {
    mcpServers: {
      'prateek-term': entry,
    },
  };
  const snippet = JSON.stringify(config, null, 2);
  try {
    await navigator.clipboard.writeText(snippet);
    setSettingsStatus('MCP config copied to clipboard — paste into your AI client config.');
  } catch {
    setSettingsStatus('Could not copy — config: ' + JSON.stringify(entry), true);
  }
}

async function registerMcpClients() {
  const btn = document.getElementById('btn-mcp-register');
  const resultEl = document.getElementById('mcp-register-result');
  if (btn) { btn.disabled = true; btn.textContent = 'Registering…'; }
  if (resultEl) resultEl.style.display = 'none';

  try {
    const res = await window.terminalAPI.mcpRegister();
    const lines = [];

    if (res.claudeCode) {
      const icon = res.claudeCode.ok ? '✓' : '✗';
      lines.push(`<span style="color:${res.claudeCode.ok ? '#a6e3a1' : '#f38ba8'}">${icon} Claude Code: ${res.claudeCode.message}</span>`);
    }
    if (res.claudeDesktop) {
      const icon = res.claudeDesktop.ok ? '✓' : '✗';
      lines.push(`<span style="color:${res.claudeDesktop.ok ? '#a6e3a1' : '#f38ba8'}">${icon} Claude Desktop: ${res.claudeDesktop.message}</span>`);
    }

    if (resultEl) {
      resultEl.innerHTML = lines.join('<br>');
      resultEl.style.display = 'block';
    }
  } catch (e) {
    if (resultEl) {
      resultEl.innerHTML = `<span style="color:#f38ba8">✗ Error: ${e.message}</span>`;
      resultEl.style.display = 'block';
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Register with AI Clients'; }
  }
}

async function chooseProfilesPath() {
  const p = await window.terminalAPI.chooseProfilesPath();
  if (!p) return;
  settingsState.profilesPath = p;
  document.getElementById('settings-profiles-path').value = p;
  setSettingsStatus('Path updated — click Save to apply.');
}

async function saveSettings() {
  // Collect rotation values from inputs before saving
  const rotSizeEl = document.getElementById('log-rotate-size');
  const rotAgeEl  = document.getElementById('log-rotate-age');
  const rotMaxEl  = document.getElementById('log-rotate-max-files');
  if (rotSizeEl)  settingsState.logRotateSizeMB   = Math.max(0, parseInt(rotSizeEl.value,  10) || 0);
  if (rotAgeEl)   settingsState.logRotateAgeDays  = Math.max(0, parseInt(rotAgeEl.value,   10) || 0);
  if (rotMaxEl)   settingsState.logRotateMaxFiles = Math.max(1, parseInt(rotMaxEl.value,   10) || 1);

  const shellEl = document.getElementById('settings-default-shell');
  if (shellEl) settingsState.defaultShell = shellEl.value || '';
  const browserEl = document.getElementById('settings-link-browser');
  if (browserEl) settingsState.linkBrowser = browserEl.value || '';
  const chanEl = document.getElementById('settings-update-channel');
  if (chanEl) settingsState.updateChannel = chanEl.value || 'auto';
  const webLocalEl = document.getElementById('toggle-web-local-shell');
  if (webLocalEl && window.terminalAPI.isWeb) settingsState.webLocalShell = webLocalEl.checked;

  await window.terminalAPI.saveSettings(settingsState);
  applyTheme(settingsState.theme);
  setSettingsStatus('Settings saved.');
  await loadProfiles();
  setTimeout(closeSettings, 800);
}

// ===== Debug Log =====

function fmtBytes(bytes) {
  if (bytes < 1024)        return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function loadDebugLog() {
  const contentEl  = document.getElementById('debug-log-content');
  const meta       = document.getElementById('debug-log-meta');
  const pathEl     = document.getElementById('debug-log-path');
  const archivesEl = document.getElementById('debug-log-archives');
  if (!contentEl) return;

  contentEl.textContent = 'Loading…';
  try {
    const [result, archives] = await Promise.all([
      window.terminalAPI.debugGetLog(),
      window.terminalAPI.debugListArchives?.() ?? [],
    ]);

    // Defensive: content must be a string
    const content = typeof result?.content === 'string' ? result.content : '';
    const size    = typeof result?.size    === 'number'  ? result.size    : 0;
    const logPath = result?.path || '';

    if (pathEl) pathEl.textContent = logPath;

    if (!content || content.trim() === '') {
      contentEl.textContent = 'No log entries yet. Enable debug logging and reproduce the issue, then click Refresh.';
      if (meta) meta.textContent = 'Empty';
    } else {
      contentEl.textContent = content;
      contentEl.scrollTop = contentEl.scrollHeight;
      const lines = content.split('\n').filter(Boolean).length;
      if (meta) meta.textContent = `${lines} lines · ${fmtBytes(size)}`;
    }

    // Show archived log list (index > 0 = archives)
    if (archivesEl) {
      const arcs = Array.isArray(archives) ? archives.filter(a => a.index > 0) : [];
      if (arcs.length === 0) {
        archivesEl.classList.add('hidden');
      } else {
        archivesEl.classList.remove('hidden');
        archivesEl.innerHTML = `<div class="debug-log-archives-title">Archived logs (${arcs.length})</div>` +
          arcs.map(a => {
            const age = Math.round((Date.now() - a.mtime) / 86400000);
            return `<div class="debug-log-archive-entry">
              <span class="archive-badge">.${a.index}</span>
              <span class="archive-size">${fmtBytes(a.size)}</span>
              <span class="archive-path" title="${escapeHtml(a.path)}">${age}d ago — ${escapeHtml(a.path.split('/').pop())}</span>
            </div>`;
          }).join('');
      }
    }
  } catch (e) {
    contentEl.textContent = 'Error reading log: ' + e.message;
  }
}

async function importSSHConfig() {
  setSettingsStatus('Importing…');
  const imported = await window.terminalAPI.importSSHConfig();
  if (!imported) { setSettingsStatus('Import cancelled.', false); return; }
  if (!imported.length) { setSettingsStatus('No hosts found in that file.', true); return; }

  const existingIds = new Set(state.profiles.map(p => p.id));
  const newProfiles = imported.filter(p => !existingIds.has(p.id));
  state.profiles = [...state.profiles, ...newProfiles];
  await window.terminalAPI.saveProfiles(state.profiles);
  renderProfilesList();
  renderSidebarHosts();
  setSettingsStatus(`Imported ${newProfiles.length} host(s).`);
}

/**
 * A JSON import updates profiles with the same id (in place) and appends new
 * ones. Returns new arrays/objects; the inputs are not changed.
 */
function mergeImportedProfiles(existing, imported) {
  const incoming = imported.filter((p) => p && typeof p === 'object');
  const byId = new Map(incoming.map((p) => [p.id, p]));
  const existingIds = new Set(existing.map((p) => p.id));
  const updated = existing.filter((p) => byId.has(p.id)).length;
  const added = incoming.filter((p) => !existingIds.has(p.id));
  return { profiles: [...existing.map((p) => byId.get(p.id) || p), ...added], added: added.length, updated };
}

async function importJSON() {
  setSettingsStatus('Importing…');
  const imported = await window.terminalAPI.importJSON();
  if (!imported) { setSettingsStatus('Import cancelled or invalid file.', true); return; }

  const merged = mergeImportedProfiles(state.profiles, imported);
  state.profiles = merged.profiles;
  await window.terminalAPI.saveProfiles(state.profiles);
  renderProfilesList();
  renderSidebarHosts();
  setSettingsStatus(`Imported ${merged.added} new host(s), updated ${merged.updated}.`);
}

/** The profiles whose ids are in `checkedIds`, in their original order. */
function selectProfiles(profiles, checkedIds) {
  return profiles.filter((p) => checkedIds.has(p.id));
}

/** Each tag once, with its colour and how many of `profiles` carry it; most used first. */
function exportTagOptions(profiles) {
  const byName = new Map();
  profiles.forEach((p) => (p.tags || []).forEach((t) => {
    const cur = byName.get(t.name) || { name: t.name, color: t.color, count: 0 };
    byName.set(t.name, { ...cur, count: cur.count + 1 });
  }));
  return [...byName.values()].sort((a, b) => b.count - a.count);
}

/** Ids of profiles carrying any of the active tag names; every id when none is active. */
function idsForTags(profiles, activeTags) {
  const hit = (p) => activeTags.size === 0 || (p.tags || []).some((t) => activeTags.has(t.name));
  return new Set(profiles.filter(hit).map((p) => p.id));
}

/** Small coloured tag label (text only, never HTML). */
function tagLabel(tag, className) {
  const el = document.createElement('span');
  el.className = className;
  el.style.background = `${tag.color}20`;
  el.style.color = tag.color;
  el.textContent = tag.name;
  return el;
}

/** The tag chips above the export list: clicking one ticks the profiles carrying it. */
function renderExportTagChips(profiles, boxes, refresh) {
  const row = document.getElementById('export-picker-tags');
  const active = new Set();
  row.replaceChildren();
  const options = exportTagOptions(profiles);
  row.classList.toggle('hidden', options.length === 0);
  if (!options.length) return () => {};
  const label = document.createElement('span');
  label.className = 'export-picker-tags-label';
  label.textContent = 'Tags:';
  row.appendChild(label);
  const chips = options.map((tag) => {
    const chip = tagLabel(tag, 'sidebar-tag-chip');
    chip.setAttribute('role', 'button');
    chip.tabIndex = 0;
    chip.title = `Select the ${tag.count} profile(s) tagged ${tag.name}`;
    chip.append(` ${tag.count}`);
    const toggle = () => {
      if (active.has(tag.name)) active.delete(tag.name); else active.add(tag.name);
      chip.classList.toggle('active', active.has(tag.name));
      const ids = idsForTags(profiles, active);
      boxes.forEach((b) => { b.checked = ids.has(b.value); });
      refresh();
    };
    chip.onclick = toggle;
    chip.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } };
    row.appendChild(chip);
    return chip;
  });
  // Select all / none start over: no tag is active any more.
  return () => { active.clear(); chips.forEach((c) => c.classList.remove('active')); };
}

/**
 * Ask which profiles to export: a checklist (all ticked) in #export-picker-modal,
 * with the profiles' tags offered as one-click selections.
 * Resolves to the chosen profiles, or null when cancelled.
 */
function pickProfilesToExport(profiles, title) {
  const modal = document.getElementById('export-picker-modal');
  const list = document.getElementById('export-picker-list');
  const count = document.getElementById('export-picker-count');
  const ok = document.getElementById('export-picker-ok');
  document.getElementById('export-picker-title').textContent = title;
  list.replaceChildren();
  const boxes = profiles.map((p) => {
    const row = document.createElement('label');
    row.className = 'export-picker-row';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = true;
    box.value = p.id;
    const name = document.createElement('span');
    name.className = 'export-picker-name';
    name.textContent = p.name || p.host || '(unnamed)';
    const where = document.createElement('span');
    where.className = 'export-picker-host';
    where.textContent = [p.protocol, p.host].filter(Boolean).join(' · ');
    where.title = where.textContent;
    const tags = document.createElement('span');
    tags.className = 'export-picker-row-tags';
    (p.tags || []).forEach((t) => tags.appendChild(tagLabel(t, 'export-picker-row-tag')));
    row.append(box, name, tags, where);
    list.appendChild(row);
    return box;
  });
  const refresh = () => {
    const n = boxes.filter((b) => b.checked).length;
    count.textContent = `${n} of ${boxes.length} selected`;
    ok.disabled = n === 0;
  };
  list.onchange = refresh;
  const clearTags = renderExportTagChips(profiles, boxes, refresh);
  document.getElementById('export-picker-all').onclick = () => { clearTags(); boxes.forEach((b) => { b.checked = true; }); refresh(); };
  document.getElementById('export-picker-none').onclick = () => { clearTags(); boxes.forEach((b) => { b.checked = false; }); refresh(); };
  refresh();
  modal.classList.remove('hidden');
  ok.focus();

  return new Promise((resolve) => {
    const done = (value) => {
      modal.classList.add('hidden');
      document.removeEventListener('keydown', onKey, true);
      resolve(value);
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    document.addEventListener('keydown', onKey, true);
    ok.onclick = () => done(selectProfiles(profiles, new Set(boxes.filter((b) => b.checked).map((b) => b.value))));
    document.getElementById('export-picker-cancel').onclick = () => done(null);
    document.getElementById('export-picker-close').onclick = () => done(null);
    modal.querySelector('.modal-backdrop').onclick = () => done(null);
  });
}

async function exportSSHConfig() {
  const chosen = await pickProfilesToExport(state.profiles, 'Export as SSH Config');
  if (!chosen) { setSettingsStatus('Export cancelled.', true); return; }
  setSettingsStatus('Exporting…');
  const ok = await window.terminalAPI.exportSSHConfig(chosen);
  setSettingsStatus(ok ? `Exported ${chosen.length} profile(s) as SSH Config.` : 'Export cancelled.', !ok);
}

async function exportJSON() {
  const chosen = await pickProfilesToExport(state.profiles, 'Export as JSON');
  if (!chosen) { setSettingsStatus('Export cancelled.', true); return; }
  setSettingsStatus('Exporting…');
  const res = await window.terminalAPI.exportJSON(chosen);
  const missing = (res && res.missingKeys) || [];
  if (!res) setSettingsStatus('Export cancelled.', true);
  else if (missing.length) setSettingsStatus(`Exported JSON. Key file not found, exported without its key: ${missing.join(', ')}`, true);
  else setSettingsStatus('Exported JSON.');
}

// ===== Actions Import / Export =====

async function exportActions() {
  if (!state.currentActions.length) return;
  const ok = await window.terminalAPI.exportActions(state.currentActions);
  if (ok) setSettingsStatus('Actions exported.');
}

async function importActions() {
  const imported = await window.terminalAPI.importActions();
  if (!imported || !imported.length) return;

  const existingNames = new Set(state.currentActions.map(a => a.name.toLowerCase()));
  let added = 0;
  imported.forEach(({ name, script }) => {
    const trimmed = (name || '').trim().slice(0, 20);
    if (!trimmed || existingNames.has(trimmed.toLowerCase())) return;
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    state.currentActions = [...state.currentActions, { id, name: trimmed, script: script || '' }];
    existingNames.add(trimmed.toLowerCase());
    added++;
  });
  renderActionsList();
  if (added) setSettingsStatus(`${added} action(s) imported.`);
}

// ===== Initialize =====

// Tag <body> with the host platform and localize modifier-key glyphs / OS
// wording. On Windows/Linux the ⌘ glyph in tooltips becomes "Ctrl" and Finder
// becomes the native file-manager name.
function applyPlatformUI() {
  const plat = (window.terminalAPI && window.terminalAPI.platform) || 'darwin';
  document.body.classList.add('platform-' + plat);
  if (plat === 'darwin') return;
  const fileMgr = plat === 'win32' ? 'File Explorer' : 'Files';
  document.querySelectorAll('[title]').forEach((el) => {
    const t = el.getAttribute('title');
    if (t && (t.includes('⌘') || t.includes('Finder'))) {
      el.setAttribute('title', t.replace(/⌘/g, 'Ctrl+').replace(/Ctrl\+\+/g, 'Ctrl+').replace(/Finder/g, fileMgr));
    }
  });

  // Re-word the "Default Terminal" section for the platform's integration model.
  const title = document.getElementById('default-terminal-title');
  const desc  = document.getElementById('default-terminal-desc');
  const btn   = document.getElementById('btn-set-default-terminal');
  if (plat === 'win32') {
    if (title) title.textContent = 'Explorer Integration';
    if (desc)  desc.textContent  = 'Add an "Open in Prateek-Term" entry to the right-click menu on folders in File Explorer.';
    if (btn)   btn.textContent   = 'Add to Explorer menu';
  } else {
    if (title) title.textContent = 'Desktop Integration';
    if (desc)  desc.textContent  = 'Register Prateek-Term with your desktop (app menu, prateekterm:// links, and "open folder" support) via a .desktop entry.';
    if (btn)   btn.textContent   = 'Register with desktop';
  }
  // "Show in Finder" → native file-manager wording.
  document.querySelectorAll('button, a, span').forEach((el) => {
    if (el.children.length === 0 && el.textContent && el.textContent.includes('Finder')) {
      el.textContent = el.textContent.replace(/Finder/g, fileMgr);
    }
  });
}

// Show "Prateek-Term v<version> (<build>)" in the custom titlebar. macOS hides
// the native title (titleBarStyle: hiddenInset), so this span is the only place
// the version and build number are visible. Kept at the START of init() and
// self-contained: when it ran last, any earlier failure (a bad session restore,
// say) left the static "Prateek-Term" placeholder and the build number simply
// vanished with no clue why — invisible whenever debug logging was off.
async function showVersionInTitle() {
  try {
    const vInfo = await window.terminalAPI.getVersionInfo();
    if (!vInfo) return;
    const titleText = `Prateek-Term ${vInfo.label || `v${vInfo.version} (${vInfo.buildNum})`}`;
    document.title = titleText;
    const appNameEl = document.querySelector('.titlebar-app-name');
    if (appNameEl) appNameEl.textContent = titleText;
  } catch (e) {
    try { window.terminalAPI.logRendererError(`title/version: ${e?.message || e}`); } catch { /* ignore */ }
  }
}

/**
 * Web only: the sidebar title is the lab's name ("Prateek's Lab") instead of
 * "Hosts". An admin double-clicks it to rename the lab for everyone.
 */
async function initLabTitle() {
  const api = window.terminalAPI;
  const el = document.querySelector('#hosts-sidebar .sidebar-title');
  if (!el || !api.isWeb || typeof api.getLab !== 'function') return;
  let info = null;
  const show = (i) => {
    if (!i || typeof i.name !== 'string') return;
    info = { ...info, ...i };
    el.textContent = info.name;
    el.title = info.admin ? `${info.name} (double-click to rename)` : info.name;
    el.classList.add('lab-title');
  };
  show(await api.getLab());
  api.onLabChanged(show);
  el.addEventListener('dblclick', () => {
    if (!info || !info.admin) return;
    const input = document.createElement('input');
    input.className = 'lab-title-input';
    input.value = info.name;
    input.maxLength = 60;
    el.replaceChildren(input);
    input.focus();
    input.select();
    let done = false;
    const finish = async (save) => {
      if (done) return;
      done = true;
      const name = input.value.trim();
      el.textContent = info.name;
      if (!save || !name || name === info.name) return;
      try { show({ name: await api.renameLab(name) }); } catch (err) { alert(err.message || String(err)); }
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
  });
  // Lab admins: Members… on the lab name (members-ui.js).
  if (typeof initMembersUI === 'function') await initMembersUI();
  // More than one lab: the name is a lab switcher (labs-ui.js).
  if (typeof initLabsUI === 'function') await initLabsUI({ showLab: show });
}

/** Web only: "Signed in as <email>" in the title bar — the identity the server acts for. */
function showWebIdentity() {
  const api = window.terminalAPI;
  const el = document.getElementById('titlebar-identity');
  if (!el || !api.isWeb || typeof api.onWebIdentity !== 'function') return;
  api.onWebIdentity((p) => {
    const email = p && typeof p.email === 'string' ? p.email : '';
    if (!email) return;
    el.textContent = `Signed in as ${email}`;
    el.title = 'The Cloudflare Access account this page acts for. Reservations and settings follow it.';
    el.classList.remove('hidden');
  });
}

async function init() {
  try {
    applyPlatformUI();
    await showVersionInTitle();
    if (typeof checkLabAccess === 'function' && !(await checkLabAccess())) return;
    await loadXtermModules();
    setupTerminalListeners();
    initTabScrollButtons();
    try {
      setupEventListeners();
    } catch (e) {
      try { window.terminalAPI.logRendererError(`setupEventListeners crash: ${e?.stack || e}`); } catch {}
      throw e;
    }
    // Apply saved theme before rendering anything
    const savedSettings = await window.terminalAPI.loadSettings();
    // Seed the shell choice now — new local tabs read it before Settings is
    // ever opened, which is where settingsState would otherwise be populated.
    settingsState.defaultShell = savedSettings.defaultShell || '';
    state.currentTheme = savedSettings.theme || 'catppuccin-mocha';
    applyTheme(state.currentTheme);
    // Restore persisted sidebar collapsed state
    if (savedSettings.sidebarCollapsed) applySidebarCollapsed(true);
    applySidebarWidth(savedSettings.sidebarWidth);
    setupSidebarResizer();
    setupSidebarSelectionKeys();
    await loadProfiles();
    // Only the initial (main) window restores the saved session. Secondary
    // windows (tab tear-off, New Window, prateekterm://…target=window) are
    // tagged ?secondary=1 by the main process and must start empty — otherwise
    // a torn-off tab reopens the entire previous session on top of itself.
    const isSecondaryWindow = new URLSearchParams(window.location.search).get('secondary') === '1';
    if (!isSecondaryWindow) await restoreSession();
    window.terminalAPI.onOpenSettings(openSettings);
    window.terminalAPI.onOpenFolder(openLocalFolderTab);
    window.terminalAPI.onAutoConnect((profile) => quickConnect(profile));
    // Reload profile list when MCP adds/removes a profile from outside the renderer
    window.terminalAPI.onProfilesChanged(() => loadProfiles());
    showWebIdentity();
    initLabTitle().catch((e) => { try { window.terminalAPI.logRendererError(`lab title: ${e?.stack || e}`); } catch {} });
    initReservations().catch((e) => { try { window.terminalAPI.logRendererError(`reservations: ${e?.stack || e}`); } catch {} });
    window.terminalAPI.rendererReady();   // flush any buffered open-folder URLs
    setupUpdateBanner();
    setupDependencyBanner();   // probe external CLI deps, highlight any missing
  } catch (err) {
    // Surface crash to main-process debug log so it shows in Settings → Developer
    try { window.terminalAPI.logRendererError(`init() crash: ${err?.stack || err}`); } catch {}
  }
}

// Save session before window closes (synchronous IPC so it completes before quit)
window.addEventListener('beforeunload', () => {
  if (state.tabs.length > 0) {
    window.terminalAPI.saveSessionSync(buildSessionData());
  } else {
    window.terminalAPI.clearSession();
  }
});

// Prevent Electron from navigating to dropped files
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => e.preventDefault());

document.addEventListener('DOMContentLoaded', init);
