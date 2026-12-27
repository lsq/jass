" Vim syntax file for Zinc
" Part of @bratel/coc-jass
if exists('b:current_syntax')
  finish
endif

syn case ignore

" Comments
syn region zincComment start="//" end="$" contains=zincTodo
syn match zincTodo contained "\<\%(TODO\|FIXME\|XXX\|NOTE\)\>"
syn region zincBlockComment start="/\*" end="\*/" contains=zincTodo

" Strings
syn region zincString start=+"+ skip=+\\\\.+ end=+"+ contains=zincColorCode,zincEscape
syn match zincColorCode contained "|[cC][0-9a-fA-F]\{8\}"
syn match zincEscape contained "|[nNrR]\|\\\\."

" Keywords
syn keyword zincKeyword library struct interface module delegate type function method native onInit onDestroy operator
syn keyword zincModifier static public private optional constant debug stub
syn keyword zincControl if else while for break do return
syn keyword zincOperator and or not
syn keyword zincConstant true false null nothing
syn keyword zincType integer real boolean string handle code nothing ability abilitybooleanfield abilitybooleanlevelarrayfield abilitybooleanlevelfield abilityintegerfield abilityintegerlevelarrayfield abilityintegerlevelfield abilityrealfield abilityreallevelarrayfield abilityreallevelfield abilitystringfield abilitystringlevelarrayfield abilitystringlevelfield agent aidifficulty alliancetype animtype armortype attacktype blendmode boolean boolexpr buff button camerafield camerasetup code commandbuttoneffect conditionfunc damagetype defeatcondition defensetype destructable dialog dialogevent effect effecttype equipmentType event eventid fgamestate filterfunc fogmodifier fogstate fogstyle force frameeventtype framehandle framepointtype gamecache gamedifficulty gameevent gamespeed gamestate gametype group handle hashtable heroattribute igamestate image integer item itembooleanfield itemintegerfield itempool itemrealfield itemstringfield itemTag itemtype leaderboard lightning limitop loadoutslot location mapcontrol mapdensity mapflag mapsetting mapvisibility metakeytype minimapicon mousebuttontype movetype multiboard multiboarditem nothing originframetype oskeytype pathingflag pathingtype placement player playercolor playerevent playergameresult playerscore playerslotstate playerstate playerunitevent quest questitem race racepreference raritycontrol real rect regentype region sound soundtype startlocprio string subanimtype targetflag terraindeformation texmapflags textaligntype texttag timer timerdialog trackable trigger triggeraction triggercondition ubersplat unit unitbooleanfield unitcategory unitevent unitintegerfield unitpool unitrealfield unitstate unitstringfield unittype unitweaponbooleanfield unitweaponintegerfield unitweaponrealfield unitweaponstringfield version volumegroup weapontype weathereffect widget widgetevent

" Numbers
syn match zincNumber "'[a-zA-Z0-9]\{4\}'"
syn match zincNumber "\<0[xX][0-9a-fA-F]\+\>"
syn match zincNumber "\<0[oO][0-7]\+\>"
syn match zincNumber "\<\$[0-9a-fA-F]\+\$\?"
syn match zincNumber "\<\d\+\.\d*\>"
syn match zincNumber "\<\.\d\+\>"
syn match zincNumber "\<\d\+\>"

" Functions
syn match zincFunction "\%(\<\%(function\|native\|method\)\>\s\+\)\@<=\h\w*"
syn match zincFunction "\<\h\w*\ze\s*("

hi def link zincComment Comment
hi def link zincBlockComment Comment
hi def link zincTodo Todo
hi def link zincString String
hi def link zincColorCode SpecialChar
hi def link zincEscape SpecialChar
hi def link zincKeyword Keyword
hi def link zincModifier StorageClass
hi def link zincControl Statement
hi def link zincOperator Operator
hi def link zincConstant Constant
hi def link zincType Type
hi def link zincNumber Number
hi def link zincFunction Function

let b:current_syntax = 'zinc'
