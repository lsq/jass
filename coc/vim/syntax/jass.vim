" Vim syntax file for JASS / vJass
" Part of @bratel/coc-jass
if exists('b:current_syntax')
  finish
endif

syn case ignore

" Comments
syn region jassComment start="//" end="$" contains=jassPreprocDirective,jassTodo
syn match jassPreprocDirective contained "!\s*\%(textmacro\|endtextmacro\|runtextmacro\|import\|inject\|endinject\|dovjassinit\|novjass\|endnovjass\|zinc\|endzinc\|external\|endexternalblock\|loaddata\)\>"
syn match jassTodo contained "\<\%(TODO\|FIXME\|XXX\|NOTE\)\>"
syn region jassBlockComment start="/\*" end="\*/" contains=jassTodo

" Strings
syn region jassString start=+"+ skip=+\\\\.+ end=+"+ contains=jassColorCode,jassEscape
syn match jassColorCode contained "|[cC][0-9a-fA-F]\{8\}"
syn match jassEscape contained "|[nNrR]\|\\\\."

" Keywords
syn keyword jassKeyword function endfunction native type globals endglobals set call takes returns extends
syn keyword jassVjassKeyword library library_once endlibrary scope endscope interface endinterface struct endstruct module endmodule method endmethod initializer finalizer onInit onDestroy hook operator needs uses requires implement this super thistype defaults allocate deallocate create destroy execute evaluate name exists size getType typeid key
syn keyword jassModifier constant local array debug private public static readonly optional stub delegate
syn keyword jassControl if else elseif endif then loop endloop exitwhen return
syn keyword jassOperator and or not
syn keyword jassConstant true false null nothing
syn keyword jassType integer real boolean string handle code nothing ability abilitybooleanfield abilitybooleanlevelarrayfield abilitybooleanlevelfield abilityintegerfield abilityintegerlevelarrayfield abilityintegerlevelfield abilityrealfield abilityreallevelarrayfield abilityreallevelfield abilitystringfield abilitystringlevelarrayfield abilitystringlevelfield agent aidifficulty alliancetype animtype armortype attacktype blendmode boolean boolexpr buff button camerafield camerasetup code commandbuttoneffect conditionfunc damagetype defeatcondition defensetype destructable dialog dialogevent effect effecttype equipmentType event eventid fgamestate filterfunc fogmodifier fogstate fogstyle force frameeventtype framehandle framepointtype gamecache gamedifficulty gameevent gamespeed gamestate gametype group handle hashtable heroattribute igamestate image integer item itembooleanfield itemintegerfield itempool itemrealfield itemstringfield itemTag itemtype leaderboard lightning limitop loadoutslot location mapcontrol mapdensity mapflag mapsetting mapvisibility metakeytype minimapicon mousebuttontype movetype multiboard multiboarditem nothing originframetype oskeytype pathingflag pathingtype placement player playercolor playerevent playergameresult playerscore playerslotstate playerstate playerunitevent quest questitem race racepreference raritycontrol real rect regentype region sound soundtype startlocprio string subanimtype targetflag terraindeformation texmapflags textaligntype texttag timer timerdialog trackable trigger triggeraction triggercondition ubersplat unit unitbooleanfield unitcategory unitevent unitintegerfield unitpool unitrealfield unitstate unitstringfield unittype unitweaponbooleanfield unitweaponintegerfield unitweaponrealfield unitweaponstringfield version volumegroup weapontype weathereffect widget widgetevent

" Numbers
syn match jassNumber "'[a-zA-Z0-9]\{4\}'"
syn match jassNumber "\<0[xX][0-9a-fA-F]\+\>"
syn match jassNumber "\<\$[0-9a-fA-F]\+\$\?"
syn match jassNumber "\<\d\+\.\d*\>"
syn match jassNumber "\<\.\d\+\>"
syn match jassNumber "\<\d\+\>"

" Functions
syn match jassFunction "\%(\<\%(function\|native\|method\)\>\s\+\)\@<=\h\w*"
syn match jassFunction "\<\h\w*\ze\s*("

hi def link jassComment Comment
hi def link jassBlockComment Comment
hi def link jassPreprocDirective PreProc
hi def link jassTodo Todo
hi def link jassString String
hi def link jassColorCode SpecialChar
hi def link jassEscape SpecialChar
hi def link jassKeyword Keyword
hi def link jassVjassKeyword Keyword
hi def link jassModifier StorageClass
hi def link jassControl Statement
hi def link jassOperator Operator
hi def link jassConstant Constant
hi def link jassType Type
hi def link jassNumber Number
hi def link jassFunction Function

let b:current_syntax = 'jass'
