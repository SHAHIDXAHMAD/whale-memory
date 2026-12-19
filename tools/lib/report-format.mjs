export const codeList = values => values.map(value => `\`${value}\``).join('、')

// 复现命令放在 sh 代码块里。文件名和抽样种子可能带空格或引号。
export function shellArg(value) {
  const text = String(value)
  return /^[\w./,-]+$/.test(text) ? text : "'" + text.replaceAll("'", "'\\''") + "'"
}
