" Filetype alias for Zinc files opened as jass-zinc
if exists('b:current_syntax')
  finish
endif
runtime! syntax/zinc.vim
if exists('b:current_syntax')
  let b:current_syntax = 'jass-zinc'
endif
