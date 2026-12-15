// 可替换文本编码(3)、文本或图像特征提取(4)。键为节点序号。
// 例：extensions.image[4]={name:'encoder',version:'weights-sha',options:{},run:async ([pixels],params)=>...}
// 返回与原生算子一致的 data、shape、axes、dtype、description，特征行序应与输入一致。
export const extensions={text:{},image:{}}
