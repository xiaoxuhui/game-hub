export const EXAMPLES = {
  bf: [
    { name: '你好，纸带', description: '用循环构造字符，输出 Hello World!。先单步观察，再加速运行。', source: '++++++++++[>+++++++>++++++++++>+++>+<<<<-]\n>++.>+.+++++++..+++.>++.<<+++++++++++++++.\n>.+++.------.--------.>+.>.', input: '', initialTape: '' },
    { name: '原样回声', description: '每次读到逗号时询问输入，数字可用逗号分隔；选择结束输入后循环退出。', source: ',[.,]', input: '你好，纸带！\n', initialTape: '' },
    { name: '把 3 搬到右边', description: '每轮让 0 号格减 1、1 号格加 1。结束时得到 0、3。', source: '+++[->+<]', input: '', initialTape: '' },
    { name: '向左走也可以', description: 'BF 在此使用双向无限纸带。负编号表示起点左侧的位置。', source: '<+++<++>>+', input: '', initialTape: '' },
    { name: '定义函数：加三', description: '定义 add3 并调用两次，在相邻两格各写入 3。可点“转换为原始代码”查看 +++>+++。', source: 'fn add3 { +++ }\n@add3\n> @add3', input: '', initialTape: '', functionsEnabled: true },
    { name: '加法：3 + 5', description: '把右格的 5 逐次搬到左格，最后 0 号格为 8，1 号格归零。', source: '+++>+++++[<+>-]<', input: '', initialTape: '' },
    { name: '乘法：3 × 4', description: '外层循环执行 3 轮，每轮给右格加 4。最后 1 号格为 12。', source: '+++[>++++<-]>', input: '', initialTape: '' },
    { name: '复制数值并保留原数', description: '先把 5 分配给两个临时格，再搬回一份。最后 0、1 号格都是 5，2 号格归零。', source: '+++++[->+>+<<]>>[-<<+>>]<<', input: '', initialTape: '' },
    { name: '倒数：5 到 1', description: '每轮先输出当前数值再减一，十进制输出为 5 4 3 2 1。', source: '+++++[.-]', input: '', initialTape: '', outputMode: 'decimal' },
    { name: '输出十个数字字符', description: '先构造 ASCII 编码 48，再连续输出字符 0～9。文本结果是 0123456789；切到十进制可看见编码 48～57。', source: '++++++++[>++++++<-]>.<+++++++++[>+.<-]', input: '', initialTape: '' },
    { name: '16 位单元回绕', description: '从 0 减一得到 65535，输出后再加一回到 0。十进制输出 65535 0；文本和 HEX 只取每个数的低 8 位。', source: '-.+.', input: '', initialTape: '', cellBits: 16, outputMode: 'decimal' },
    { name: '有符号数：跨过零点', description: '开启 8 位有符号数，从 −2 连续加一。十进制输出 −2 −1 0 1，观察数值跨过零点。', source: '.+.+.+.', input: '', initialTape: '-2', signedCells: true, outputMode: 'decimal' }
  ],
  bf2d: [
    { name: '四个方向走一圈', description: '用 >、v、<、^ 绕一个方块：四格依次写入 1、2、3、4，最后回到 (0,0)。^ 上移，v 下移，均可直接用键盘输入。', source: '+>++v+++<++++^', input: '', initialTape: '' },
    { name: '把 3 搬到下方', description: '每轮把 (0,0) 减 1、(0,1) 加 1，再回到上格判断循环。最后向下移动并输出 3。', source: '+++[-v+^]v.', input: '', initialTape: '', outputMode: 'decimal' },
    { name: '四行读入再输出', description: '把 A、B、C、D 读入同一列的四行，再回到顶端向下逐行输出 ABCD。', source: ',v,v,v,^^^.v.v.v.', input: 'ABCD', inputMode: 'text', inputPolicy: 'preset', initialTape: '' },
    { name: '上方和左方也能写', description: '从原点向上、左、下、右走一圈，在负坐标区域写入数值；网格可向四个方向扩展。', source: '^+<++v+++>++++', input: '', initialTape: '' },
    { name: '函数画两列', description: 'column 在当前行写 1、下方写 2，再回到原行。横移后再调用一次，得到两行两列。', source: 'fn column { +v++^ }\n@column > @column', input: '', initialTape: '', functionsEnabled: true }
  ],
  pdouble: [
    { name: '认识 λ 和 R', description: 'λ 先将当前符号加 1，再左移；R 右移。观察两条指令如何配合。', source: 'λRλRλR', input: '', initialTape: '', symbols: 4 },
    { name: '清除连续的 1', description: '二元字母表下，λ 把 1 变成 0 并左移；遇到空白 0 时退出循环。', source: '(λ)', input: '', initialTape: '1 1 1 1', symbols: 2 },
    { name: '原地归零', description: '重复 λR，直到当前格按模 4 回绕到空白符号 0。', source: '(λR)', input: '', initialTape: '2', symbols: 4 },
    { name: '嵌套循环', description: '内层循环先清零，随后 λ 改写并左移；外层在空白格结束。', source: '((λR)λ)', input: '', initialTape: '1', symbols: 2 },
    { name: '询问输入（扩展）', description: '输入 3,72：先在 0 号格写入 3，λ 将其变成 4 并左移，再在 −1 号格写入 72。', source: ',λ,', input: '', initialTape: '', symbols: 256 },
    { name: '定义函数：加一', description: '定义 inc 为 λR，调用三次后，0 号格为 3。转换后就是 λRλRλR。', source: 'fn inc { λR }\n@inc @inc @inc', input: '', initialTape: '', symbols: 16, functionsEnabled: true },
    { name: '向左写下四个 1', description: '每个 λ 在当前格写入 1 并左移。最后 0、−1、−2、−3 号格为 1，读写头停在 −4。', source: 'λλλλ', input: '', initialTape: '', symbols: 2 },
    { name: '二进制进位：0111 加一', description: '循环把末尾的 1 变成 0 并左移，遇到第一个 0 时写成 1。初始 0111 变成 1000，读写头停在 −3。', source: '(λ)λR', input: '', initialTape: '0 1 1 1', symbols: 2 },
    { name: '用加一实现减一', description: '模 4 时，连续加三等于减一。定义 dec 并调用两次，0 号格从 3 变为 1。', source: 'fn dec { λRλRλR }\n@dec @dec', input: '', initialTape: '3', symbols: 4, functionsEnabled: true },
    { name: '逐格翻转二进制', description: '二元字母表中加一会翻转 0 和 1。由右向左处理三格，把 101 改成 010。', source: 'λλλ', input: '', initialTape: '1 0 1', symbols: 2 },
    { name: '保持原值向左移动', description: '模 4 时让同一格加四次会恢复原值，最后一次 λ 再左移。调用两次后，纸带仍为 1 2 3，读写头到达 −2。', source: 'fn left { λRλRλRλ }\n@left @left', input: '', initialTape: '1 2 3', symbols: 4, functionsEnabled: true },
    { name: '读入数字再加二（扩展）', description: '使用预置的十进制数值 5，读入后通过两次 λR 加二。最后 0 号格为 7；逗号是本实验的输入扩展。', source: ',λRλR', input: '5', inputMode: 'decimal', inputPolicy: 'preset', initialTape: '', symbols: 16 },
    { name: '向右延伸：写下三个 1', description: 'R 可以越过 0 号格并向右扩展；λ 仍将当前格加一再左移。最后 1、2、3 号格各为 1，读写头停在 2 号格。双向纸带是本实验的扩展。', source: 'RλRRλRRλ', input: '', initialTape: '', symbols: 4 }
  ],
  tm: [
    { name: '一元数加一', description: '从 0 号格开始向右数 1，遇到空白 0 就写入 1 并停机。三个 1 会变成四个。', source: 'q0 1 -> q0 1 R\nq0 0 -> halt 1 N', input: '', initialTape: '1 1 1', symbols: 2 },
    { name: '清除纸带', description: '向右将每个 1 擦成空白 0。读到原有的空白后停机。', source: 'q0 1 -> q0 0 R\nq0 0 -> halt 0 N', input: '', initialTape: '1 1 1 1', symbols: 2 },
    { name: '判断 1 的个数是奇是偶', description: '每读到一个 1 就切换奇偶状态。遇到空白后，偶数个进入 accept，奇数个进入 reject。', source: 'q0 1 -> odd 1 R\nodd 1 -> q0 1 R\nq0 0 -> accept 0 N\nodd 0 -> reject 0 N', input: '', initialTape: '1 1 1 1' },
    { name: '多字符符号', description: '把两格的「红蓝」和「🔴🔵」依次换成 A01 和完成，读到空白符号「空格」后停机。', source: 'q0 红蓝 -> next A01 R\nnext 🔴🔵 -> check 完成 R\ncheck 空格 -> halt 空格 N', input: '', initialTape: '红蓝, 🔴🔵', blankSymbol: '空格' },
    { name: '翻转二进制串', description: '把 0 改成 1、1 改成 0，遇到空白 _ 停机。初始 101 变成 010，数据 0 与空白 _ 分开表示。', source: 'q0 0 -> q0 1 R\nq0 1 -> q0 0 R\nq0 _ -> halt _ N', input: '', initialTape: '1 0 1', blankSymbol: '_' },
    { name: '二进制加一：1011 → 1100', description: '先走到数字右端，再向左传播进位。末尾两个 1 归零，前面的 0 变成 1，得到 1100。', source: 'q0 0 -> q0 0 R\nq0 1 -> q0 1 R\nq0 _ -> carry _ L\ncarry 1 -> carry 0 L\ncarry 0 -> halt 1 N\ncarry _ -> halt 1 N', input: '', initialTape: '1 0 1 1', blankSymbol: '_' },
    { name: '一元数相加：3 + 2', description: '两段 1 用 0 分隔。把分隔符变成 1，再擦掉最后一个 1，111011 变成 11111。', source: 'q0 1 -> q0 1 R\nq0 0 -> tail 1 R\ntail 1 -> tail 1 R\ntail _ -> erase _ L\nerase 1 -> halt _ N', input: '', initialTape: '1 1 1 0 1 1', blankSymbol: '_' },
    { name: '向两侧写入汉字', description: '从空纸带出发，在 −1、0、1 号格分别写入「左」「中」「右」，观察读写头向两侧移动。', source: 'q0 □ -> west 中 L\nwest □ -> middle 左 R\nmiddle 中 -> east 中 R\neast □ -> halt 右 N', input: '', initialTape: '', blankSymbol: '□' },
    { name: '循环替换三种颜色', description: '一次从左到右扫描，依次按 红→蓝、蓝→绿、绿→红 改写。红 蓝 绿 红 变成 蓝 绿 红 蓝。', source: 'q0 红 -> q0 蓝 R\nq0 蓝 -> q0 绿 R\nq0 绿 -> q0 红 R\nq0 _ -> halt _ N', input: '', initialTape: '红 蓝 绿 红', blankSymbol: '_' },
    { name: '判断是否含有 0', description: '向右扫描二进制串，读到 0 就接受；一直到空白都没读到 0 则拒绝。试着把 1110 改成 1111。', source: 'q0 1 -> q0 1 R\nq0 0 -> accept 0 N\nq0 _ -> reject _ N', input: '', initialTape: '1 1 1 0', blankSymbol: '_' },
    { name: '复制一元数', description: '用 X 标记左段中已经复制的 1，逐个在 # 右侧追加 1，最后恢复标记。111# 变成 111#111。', source: 'q0 1 -> mark X R\nq0 # -> clean # L\nmark 1 -> mark 1 R\nmark # -> append # R\nappend 1 -> append 1 R\nappend _ -> back 1 L\nback 1 -> back 1 L\nback # -> rewind # L\nrewind 1 -> rewind 1 L\nrewind X -> q0 X R\nclean X -> clean 1 L\nclean _ -> halt _ R', input: '', initialTape: '1 1 1 #', blankSymbol: '_' },
    { name: '判断二进制回文', description: '每轮用 X 标记最左端和最右端的未处理符号，比较是否相同。1001 接受，改成 1011 会拒绝；标记保留在纸带上。', source: 'q0 X -> q0 X R\nq0 0 -> seek0 X R\nq0 1 -> seek1 X R\nq0 _ -> accept _ N\nseek0 0 -> seek0 0 R\nseek0 1 -> seek0 1 R\nseek0 X -> seek0 X R\nseek0 _ -> check0 _ L\nseek1 0 -> seek1 0 R\nseek1 1 -> seek1 1 R\nseek1 X -> seek1 X R\nseek1 _ -> check1 _ L\ncheck0 X -> check0 X L\ncheck0 0 -> back X L\ncheck0 1 -> reject 1 N\ncheck0 _ -> accept _ N\ncheck1 X -> check1 X L\ncheck1 1 -> back X L\ncheck1 0 -> reject 0 N\ncheck1 _ -> accept _ N\nback 0 -> back 0 L\nback 1 -> back 1 L\nback X -> back X L\nback _ -> q0 _ R', input: '', initialTape: '1 0 0 1', blankSymbol: '_' }
  ]
};
