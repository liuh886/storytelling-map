/* A fictional court drama. No map anchor here represents a journey. */
globalThis.PalaceStory = {
  id: 'twoCapitals',
  title: '两京一纸书',
  subtitle: '崇祯十七年春 · 北京',
  disclaimer: '历史推演｜人物对白、会面次序及选择后果均为创作，并非史料原话。',
  history: '崇祯十七年二月，李邦华密请皇帝守北京、由太子在南京监国。李明睿另议皇帝南迁。两议都未获准。《明史》本纪合记两议，李邦华传分述其人；《明季北略》另记对太子年少的顾虑。史书没有替另一种选择写下结局。',
  sources: [
    {title: '《明史》卷二十四 · 庄烈帝二，十七年二月', url: 'https://zh.wikisource.org/zh-hans/明史/卷24#崇禎十七年'},
    {title: '《明史》卷二六五 · 李邦华传', url: 'https://zh.wikisource.org/zh-hans/明史/卷265'},
    {title: '计六奇《明季北略》卷二十 · 李邦华议南迁（影印本第 141 页）', url: 'https://upload.wikimedia.org/wikipedia/commons/4/4a/NLC511-027032013020467-14300_%E6%98%8E%E5%AD%A3%E5%8C%97%E7%95%A5_%E7%AC%AC2%E5%8D%B7.pdf#page=141'}
  ],
  map: {
    places: {north:'北京', south:'南京'},
    disclaimer: '两京仅示意南北方位，不代表人物实际行程。',
    states: {
      debate: {north:'天子与太子在京，去留未定。', south:'留都。是天子亲往，还是太子监国？'},
      stay: {north:'父子同留北京。', south:'南迁与监国两议皆罢。'},
      heir: {north:'天子留守北京。', south:'拟由太子监国，遇灾可先赈后报。'},
      court: {north:'天子拟离京。京中事务，谁来接手？', south:'诏拟天子亲往，尚未启程。'},
      reconsider: {north:'暂不下诏，廷臣具名再议。', south:'未得诏令，留都的职分不变。'}
    }
  },
  start: 'lamp',
  nodes: {
    lamp: {
      title: '灯下的密疏', art: 'lantern', mapState: 'debate', talkLimit: 2,
      text: '你是崇祯。太原失守的消息刚到。儿子伏在舆图前，拿两枚镇纸压住北京和南京。殿外，两位姓李的大臣都在等你。钟响之前，只够问两个人。',
      talks: [
        {id: 'memorial', name: '李邦华', set: ['secret'],
          line: '陛下留京，太子去南京监国，替您理政。臣把这话写进密疏，就是怕明早街上只剩一句：皇上要走了。'},
        {id: 'debate', name: '李明睿', set: ['petition'],
          line: '南京接到两道相反的旨意，一道出自父亲，一道出自儿子，听谁的？臣请陛下亲往。若要当廷说，臣来开这个口。'},
        {id: 'son', name: '皇太子', set: ['family'],
          line: '父皇，我听见他们说要送我走。太傅说，监国得自己拿主意。可昨天我替您批了一行字，您叫我全擦了。'}
      ],
      choices: [
        {id: 'seal', label: '收起密疏，只与太子商量', requires: ['secret'], locked: '先听李邦华的密议', set: ['private'], next: 'draft',
          effect: '你将密疏递给儿子。李明睿在门外等了许久，没等到传召。'},
        {id: 'open', label: '召群臣，让李明睿先说', requires: ['petition'], locked: '先问李明睿是否敢说', set: ['public'], next: 'draft',
          effect: '李明睿才说出“南迁”，便有人要求查办泄密之人。众人都望着你。'},
        {id: 'listen', label: '先叫一声儿子，不谈君臣', requires: ['family'], locked: '先问太子的心事', set: ['father'], next: 'draft',
          effect: '你把朱笔放到儿子手里。他低头蘸了墨，却迟迟没有落笔。'}
      ]
    },
    draft: {
      title: '谁来落笔', art: 'dawn', mapState: 'debate', talkLimit: 2,
      text: '天将亮了。拟旨的纸摊在案头，第一行还是空的。你可以再问两个人。',
      variants: [
        {requires: ['private'], text: '太子读完密疏，在“监国”两字下点了一点。“父皇，这两个字，到底有多重？”'},
        {requires: ['public'], text: '殿里无人再提南京。李明睿仍跪在原处。下一句话，是替他解围，还是让他独自担下？'},
        {requires: ['father'], text: '儿子在纸角写了个“家”字，又用袖子盖住。“父皇，若我说不想走，您还肯听么？”'}
      ],
      talks: [
        {id: 'authority', name: '李邦华', set: ['scope'],
          line: '请您在诏上写清：哪些事太子能做主。若每封急奏还得送回北京，他在南京，也只是个等信的孩子。',
          variants: [{requires: ['public'], line: '方才群臣只听见“南迁”。请陛下分明说一句：您留北京。若遣太子，还须写清他能做什么主。'}]},
        {id: 'witness', name: '李明睿', set: ['burden'],
          line: '陛下若要亲往，诏上请别写“群臣请”。今夜说过这话的，臣只敢认自己。',
          variants: [{requires: ['private'], line: '方才门没开，臣以为今日不必再说了。如今臣还想问一句：若您亲往，可肯让京里人先听您亲口说？'},
            {requires: ['public'], line: '方才臣开了口。如今有人要问臣的罪。陛下若还认这道议，请把“臣请”改作“朕意”。'}]},
        {id: 'reply', name: '皇太子', set: ['answer'],
          line: '要是南京报来水患，开仓赈济，我能当日就准吗？还是得等您回信？',
          variants: [{requires: ['father'], line: '我不想走。可要是真得去，孩儿想管一件实事。倘若南京有人挨饿，我能自己下令开仓吗？'},
            {requires: ['family'], line: '昨儿那行字，我还记得。“准开仓赈济。”到了南京再写一次，您还会叫我擦掉吗？'}]}
      ],
      choices: [
        {id: 'commission', label: '朕留京。准太子在南京自行赈济', requires: ['scope','answer'], locked: '问过李邦华和太子，再定授权', next: 'regent',
          effect: '“遇灾准先赈后报。”这一次，你没有叫他擦掉。'},
        {id: 'assume', label: '朕亲往南京。南迁是朕的主意', requires: ['burden'], locked: '听李明睿说完，谁来担责', next: 'journey',
          effect: '你划掉奏疏上的名字，提笔写下“朕意”。'},
        {id: 'remain', label: '两议都驳回。朕与太子同留北京', next: 'stay',
          effect: '你将两份奏疏并排摆好，各批了一个“不”字。'},
        {id: 'defer', label: '先不下诏，让廷臣具名再议', requires: ['public'], locked: '须在前一幕召集群臣', next: 'wait',
          effect: '你把纸传了下去。李明睿写了名字，递给下一人。'}
      ]
    },
    regent: {
      title: '朱笔留在他手里', art: 'after', seal: '留京授权', ending: true, mapState: 'heir',
      text: '太子把纸折好，照例要把朱笔还你。这回你摇了摇头。他先是一喜，继而问：“若我准错了呢？”窗外天亮，你才发觉，自己也没想好怎么回答。',
      variants: [{requires: ['father'],text: '儿子把写着“家”的纸角撕下，折进袖中。他答应接旨，却请你也答应一件事：“将来给我写信，偶尔也叫一声儿子。”'}]
    },
    journey: {
      title: '诏书上的两个字', art: 'after', seal: '亲议南迁', ending: true, mapState: 'court',
      text: '诏稿上写明你要亲赴南京。李明睿轻轻吐出一口气。门口传来个小吏的声音：“那明日，京里的百姓到哪儿递状子？”抄诏的人停下了笔。',
      variants: [{requires: ['public'],text: '听到“朕意”，李明睿终于站了起来。方才要问他罪的人转身向你行礼：“敢问陛下，明日京里百姓的状子，谁来接？”'}]
    },
    stay: {
      title: '两枚镇纸', art: 'after', seal: '两议俱罢', ending: true, mapState: 'stay',
      text: '你把南京那枚镇纸移回北京。儿子把两枚靠在一起。李邦华收好密疏，走到门口，又回头看了一眼空下来的南京。',
      variants: [{requires: ['public'], text: '众人齐声称是。李明睿最后一个退出去。你想起是自己叫他先说的。隔日，他的奏疏送进来，通篇只有一句“臣谨遵旨”。'}]
    },
    wait: {
      title: '只有一个名字', art: 'after', seal: '具名再议', ending: true, mapState: 'reconsider',
      text: '纸从殿尾传回，还是只有李明睿一个名字。你把奏疏翻了个面，背后也空着。太子小声问：“父皇，明天还要叫他第一个说吗？”'
    }
  }
};
