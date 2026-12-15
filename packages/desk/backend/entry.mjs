// 仅供隔离审阅。由宿主在模型参数之外负责授权、操作号和重试。
// 示例格式不注册工具，不接受上下文，不连接任何应用。
const itemId={type:'string',description:'作品编号'}
const text={type:'string',description:'正文，可为空'}
const baseVersion={type:'integer',minimum:1,description:'作品当前版本号'}

function tool(name,description,properties={},required=Object.keys(properties)){
  return {name,description,parameters:{type:'object',properties,required,additionalProperties:false}}
}
const tools=[
  tool('workspace_list','书架目录，含标题和版本，不含正文。'),
  tool('workspace_create','新增作品，允许同名。',{title:{type:'string',description:'标题，可为空，保留首尾空白'},text}),
  tool('workspace_read','按编号读作品。省略稿号时返回当前稿。',{itemId,revision:{type:'integer',minimum:1,description:'稿号'}},['itemId']),
  tool('workspace_save','保存本次已读的可编辑稿。正文相同不增版。',{itemId,baseRevision:{type:'integer',minimum:1,description:'当前稿号'},baseVersion,text}),
  tool('workspace_set_status','修改作品状态。搁置或定稿后只读，恢复编辑后重新读取才可写入。',{
    itemId,baseVersion,status:{type:'string',enum:['active','paused','done'],description:'分别为可编辑、搁置、定稿'}
  })
]
const errors={
  forbidden:'当前没有访问权限。',invalid:'参数无效。',not_found:'没有这一项。',
  unresolved:'有尚未处理的保存，未替换原请求。',conflict:'版本已变动。',read_required:'缺少本次对当前稿的读取。',inactive:'当前作品只读。',
  operation_conflict:'请求与原操作不一致。',storage_error:'存储暂不可用。',commit_unknown:'提交结果未确认，请勿另发请求，由调用方核对。'
}
const intro='这里是书桌。'
const fixed=JSON.stringify({intro,tools,errors})

export function entry(){return fixed}



