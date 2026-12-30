import { Modal, Setting, type App } from 'obsidian';
import type { Conversion } from './codec';
import type { updateState } from './pairs';

type Change = ReturnType<typeof updateState>;

export class ConversionPreview extends Modal {
  private fit = true;
  private settled = false;
  private finish?: (action: 'fit' | 'original' | 'compare' | null) => void;

  constructor(
    app: App,
    private from: string,
    private to: string,
    private result: Conversion,
    private change?: Change,
    private managed?: boolean,
  ) {
    super(app);
  }

  requestChoice() {
    return new Promise<'fit' | 'original' | 'compare' | null>((resolve) => {
      this.finish = resolve;
      this.open();
    });
  }

  private choose(action: 'fit' | 'original' | 'compare') {
    this.settled = true;
    this.finish?.(action);
    this.close();
  }

  onClose() {
    if (!this.settled) this.finish?.(null);
    this.contentEl.empty();
  }

  onOpen() {
    const { contentEl, from, to, result, change } = this;
    const conflict = change === 'conflict';
    const ext = to.slice(to.lastIndexOf('.'));
    this.setTitle(
      conflict ? 'Изменены оба холста' : (change ? 'Обновить' : 'Создать') + ' версию ' + ext + '?',
    );
    contentEl.addClass('qspace-convert');
    const path = contentEl.createEl('p', { text: from + ' → ' });
    path.createEl('strong', { text: to });
    contentEl.createEl('p', {
      text:
        'Карточек · ' +
        result.nodes +
        '　Связей · ' +
        result.edges +
        (result.files ? '　Файлов · ' + result.files : ''),
    });
    if (conflict) {
      contentEl.createEl('p', {
        text: 'Обе версии изменились после преобразования. Откройте их рядом, чтобы сравнить правки. Оба файла сохранятся.',
      });
    } else {
      if (this.managed)
        contentEl.createEl('p', {
          text: 'Копия будет в корне хранилища, за пределами папки Q Space. Синхронизация на неё не распространяется.',
        });
      if (change) {
        const label =
          change === 'target'
            ? 'Изменена только версия, которую вы заменяете.'
            : change === 'source'
              ? 'Изменён только исходный файл.'
              : 'После преобразования версии не менялись.';
        contentEl.createEl('p', { text: label, cls: change === 'target' ? 'qspace-warning' : '' });
      }
      contentEl.createEl('p', {
        text: change
          ? 'Предыдущая версия ' +
            ext +
            ' останется в черновиках. Её можно вернуть командой «Восстановить черновик».'
          : 'Исходный файл останется на месте. Версии редактируются независимо.',
      });
      if (result.fitted)
        new Setting(contentEl)
          .setName('Подогнать высоту карточек под текст')
          .setDesc(
            'Карточек с увеличенной высотой · ' +
              result.fitted +
              '. Отключите для сохранения исходных размеров.',
          )
          .addToggle((toggle) =>
            toggle.setValue(true).onChange((value) => {
              this.fit = value;
            }),
          );
      if (result.losses.length) {
        const list = contentEl.createEl('ul');
        for (const text of result.losses) list.createEl('li', { text });
      }
    }
    new Setting(contentEl)
      .addButton((b) => b.setButtonText('Отмена').onClick(() => this.close()))
      .addButton((b) => {
        b.setButtonText(
          conflict ? 'Сравнить рядом' : change ? 'Обновить и открыть' : 'Создать и открыть',
        ).onClick(() => this.choose(conflict ? 'compare' : this.fit ? 'fit' : 'original'));
        if (change === 'target') b.setWarning();
        else b.setCta();
      });
  }
}
