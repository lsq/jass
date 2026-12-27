augroup coc_jass_ftdetect
  autocmd!
  autocmd BufNewFile,BufRead *.j,*.jass,*.ai setfiletype jass
  autocmd BufNewFile,BufRead *.zn setfiletype jass-zinc
augroup END
