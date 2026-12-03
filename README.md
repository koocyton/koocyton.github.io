# koocyton`s blog

文章放在 `content/posts/<slug>.md`，图片和附件放在同名目录
`content/posts/<slug>/`，并一起提交到 Git。例如：

```text
content/posts/52.u50plus-si4732-bt.md
content/posts/52.u50plus-si4732-bt/u50pro-si4732-ac6956c8-ac8091.png
content/posts/52.u50plus-si4732-bt/jl_isd.fw
```

Markdown 中用 `![说明](图片文件名)` 显示图片，用 `[下载说明](附件文件名)`
提供下载链接。

`npm run dev`、`npm run dev:webpack` 和 `npm run build` 会自动将附件目录同步到
`public/posts/`，构建后发布到 `/posts/<slug>/`。新增的生成文件无需重复提交；
已有的 `public/posts/` 文件仍保留。开发服务运行期间新增或修改附件后，可执行
`npm run sync:post-assets` 重新同步。

元素塔防的入口为 `content/posts/54.elementTD.md`，游戏文件保存在
`content/posts/54.elementTD/game/`，首页点击后直接进入游戏。运行
`npm run build` 后，完整游戏会导出到 `out/posts/54.elementTD/game/`，
现有 GitHub Pages 工作流会随站点一起发布。Ruffle、WebAssembly、SWF
均为本地资源，无需后端或额外安装 Flash；预览导出文件时应使用 HTTP
静态服务器，不能直接双击 HTML。
