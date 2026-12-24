// 우하단 일정 알림 창. 문구는 메인이 다 만들어 보내고, 여기서는 그리고 누른 버튼만 돌려준다.
const root = document.getElementById('cards');

function make(tag: string, className: string, text = ''): HTMLElement {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  return e;
}

function cardOf(c: Seorap.ReminderCard): HTMLElement {
  const card = make('div', `card${c.missed ? ' missed' : ''}`);
  card.dataset['key'] = c.key;
  card.append(make('div', 'head', c.head));
  for (const l of c.lines) {
    const line = make('div', 'line');
    line.append(make('div', 'title', l.title), make('div', 'sub', l.sub));
    card.append(line);
  }
  const actions = make('div', 'actions');
  for (const b of c.buttons) {
    const btn = make('button', b.action === 'ok' ? 'primary' : '', b.label);
    btn.dataset['action'] = b.action;
    btn.addEventListener('click', () => window.reminder.act(c.key, b.action));
    actions.append(btn);
  }
  card.append(actions);
  return card;
}

if (root) {
  // 바뀌지 않은 카드는 그대로 둔다. 다시 만들면 하나를 닫을 때마다 나머지가 새로 뜨는 것처럼 움직인다.
  let drawn = new Map<string, HTMLElement>();
  window.reminder.onShow((cards) => {
    drawn = new Map(
      cards.map((c) => {
        const id = JSON.stringify(c);
        return [id, drawn.get(id) ?? cardOf(c)];
      }),
    );
    for (const card of Array.from(root.children))
      if (![...drawn.values()].includes(card as HTMLElement)) card.remove();
    [...drawn.values()].forEach((card, i) => {
      if (root.children[i] !== card)
        root.insertBefore(card, root.children[i] ?? null);
    });
    window.reminder.resize(root.offsetHeight);
  });
}
