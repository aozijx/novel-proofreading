// 本地开发服务器注入的编辑模式标记；静态构建不注入
interface Window {
  __PROOFREAD_EDIT__?: string;
}
