# 地图档案卡

使用 `infoCard` 为地图添加档案卡。以下配置已写入 `specs/examples/countries-population.spec.json`，可直接运行该示例验证点击与懒加载。

```json
{
  "infoCard": {
    "dataset": "ne-110m-countries",
    "matchField": "ADMIN",
    "layers": ["population"],
    "layout": {
      "title": { "zh": "国家档案", "en": "Country profile" },
      "titleField": "NAME",
      "stats": [
        { "field": "POP_EST", "label": { "zh": "估算人口", "en": "Population estimate" },
          "number": { "zh": { "scale": 0.0001, "digits": 1, "suffix": " 万" }, "en": { "group": true } } }
      ]
    }
  }
}
```

选择图层和档案数据集中共同的唯一匹配字段。默认使用 name，英文可使用同名字段加 _en。layers 限制响应点击的图层。首屏仅加载索引，首次打开时请求完整档案并缓存。可通过 window.__atlas.openInfoCard('China') 打开匹配条目。

布局可以包含 stats 指标、bar 百分比条、lists 对象数组、sections 文本、stories 可折叠故事和 noteField 附注。数字先乘 scale，再按 digits 和 group 格式化。缺失值显示破折号。标题及标签支持字符串和双语对象，字段值只按文本显示。

完整示例见同目录 coastal-city.json。保留旧版 cityCard 作为该预设的入口。每张图只能指定一种卡片。
