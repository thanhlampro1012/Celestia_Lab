/**
 * Lời dẫn viết tay cho từng cảnh và màu sáng của ngôi sao trong cảnh đó.
 * Mỗi câu gồm [tiếng Việt, tiếng Anh]. Câu nào nói về con số đều đúng với cảnh đang chạy hoặc với đời thật.
 */
import type { Locale } from '../i18n/translations';

export interface SceneScript {
  /** Màu nhấn của giao diện, lấy từ ánh sáng của cảnh. */
  star: string;
  lines: ReadonlyArray<readonly [string, string]>;
}

const DEFAULT_SCRIPT: SceneScript = {
  star: '#f2c98a',
  lines: [
    [
      'Cảnh này do bạn dựng. Không có lời dẫn sẵn, cứ xem nó đi về đâu.',
      'You made this one. There is no script for it, so watch where it goes.'
    ]
  ]
};

export const SCENE_SCRIPTS: Readonly<Record<string, SceneScript>> = {
  'solar-mini': {
    star: '#ffc27a',
    lines: [
      [
        'Helios ở giữa giữ cả bọn lại. Bỏ nó đi thì mỗi hành tinh bay thẳng một đường.',
        'Helios in the middle holds them all. Take it away and every planet flies off in a straight line.'
      ],
      [
        'Luna chỉ cách Terra một quãng ngắn. Xa hơn chút nữa là Helios giật mất.',
        'Luna keeps very close to Terra. A little farther out and Helios would steal it.'
      ],
      [
        'Halley-X đi rất chậm khi ở xa, rồi lao nhanh khi về gần.',
        'Halley-X drifts slowly when it is far away, then races when it comes back in.'
      ],
      [
        'Hành tinh càng ở ngoài thì một năm của nó càng dài.',
        'The farther out a planet is, the longer its year.'
      ]
    ]
  },
  'binary-stars': {
    star: '#ff9f73',
    lines: [
      [
        'Hai ngôi sao này không quay quanh nhau. Chúng cùng quay quanh khoảng trống ở giữa.',
        'These two do not circle each other. Both circle the empty space between them.'
      ],
      [
        'Kepler-16b có thật. Nó cách ta khoảng 245 năm ánh sáng và cũng có hai mặt trời.',
        'Kepler-16b is real. It is about 245 light years away and it does have two suns.'
      ],
      [
        'Hành tinh ở đây phải đứng thật xa, nếu không hai ngôi sao sẽ thay nhau kéo nó văng đi.',
        'Planets here have to keep their distance, or the two stars take turns pulling until they are thrown out.'
      ]
    ]
  },
  'figure-eight': {
    star: '#8fd0c2',
    lines: [
      [
        'Ba ngôi sao, chung một con đường, không bao giờ đụng nhau.',
        'Three stars, one road, and they never touch.'
      ],
      [
        'Thử thả thêm một hòn đá vào đây. Vũ điệu này rất dễ vỡ.',
        'Try adding a rock here. This dance breaks easily.'
      ],
      [
        'Kéo bánh xe sang trái, chúng sẽ đi ngược lại đúng con đường ấy.',
        'Drag the wheel to the left and they walk the same road backward.'
      ]
    ]
  },
  'lagrange-trojans': {
    star: '#ffd59a',
    lines: [
      [
        'Đám đá đi trước và đi sau Jove luôn giữ một khoảng, như có ai cầm tay.',
        'The rocks ahead of Jove and behind it always keep their distance, as if someone held their hands.'
      ],
      [
        'Sao Mộc ngoài đời cũng có hai đám đá như vậy, hơn mười nghìn hòn đã được đếm.',
        'The real Jupiter has two swarms like these. More than ten thousand have been counted.'
      ],
      [
        'Kính JWST thật đứng ở một điểm như thế, cách Trái Đất một triệu rưỡi cây số.',
        'The real JWST sits at a point like this, one and a half million kilometres from Earth.'
      ]
    ]
  },
  'accretion-disk': {
    star: '#ffb27d',
    lines: [
      [
        'Trái Đất đã bắt đầu như thế này: đá đụng đá, rồi dính lại.',
        'This is how Earth began: rock hit rock and stayed.'
      ],
      [
        'Hòn nào lớn trước thì kéo mạnh hơn, nên càng lúc càng lớn nhanh.',
        'Whoever grows first pulls harder, so it grows faster and faster.'
      ],
      [
        'Đếm thử xem còn lại mấy hòn. Lúc đầu có hai mươi ba.',
        'Count how many are left. There were twenty-three at the start.'
      ]
    ]
  },
  'black-hole-system': {
    star: '#ffab66',
    lines: [
      [
        'Thứ sáng lên không phải hố đen. Đó là khí nóng đang xoáy quanh nó.',
        'The glow is not the black hole. It is hot gas swirling around it.'
      ],
      [
        'Miller bay sát tới mức đường đi của nó xoay dần sau mỗi vòng. Einstein tính trước được chuyện này.',
        'Miller flies so close that its path slowly turns with every lap. Einstein worked that out in advance.'
      ],
      [
        'Thử thả một hòn đá sát vào giữa. Có một khoảng cách mà không gì bay vòng nổi nữa.',
        'Try dropping a rock near the middle. There is a distance where nothing can keep circling.'
      ]
    ]
  },
  'tidal-disruption': {
    star: '#ff9a76',
    lines: [
      [
        'Cryo và Pyro đang đi về phía không nên tới.',
        'Cryo and Pyro are heading where they should not go.'
      ],
      [
        'Đứng gần hố đen, chân bạn bị kéo mạnh hơn đầu. Hành tinh cũng vậy.',
        'Near a black hole your feet are pulled harder than your head. So is a planet.'
      ],
      [
        'S2 có thật. Cứ mười sáu năm nó lướt qua hố đen giữa dải Ngân Hà một lần.',
        'S2 is real. Every sixteen years it sweeps past the black hole at the heart of the Milky Way.'
      ]
    ]
  },
  'binary-black-hole-merger': {
    star: '#b9c4ff',
    lines: [
      [
        'Mỗi vòng, chúng mất một chút năng lượng cho những gợn sóng này và gần nhau thêm.',
        'With every lap they lose a little energy to these ripples and draw closer.'
      ],
      [
        'Lúc LIGO nghe được, gợn sóng ấy đã đi hơn một tỷ năm.',
        'By the time LIGO heard it, the ripple had been travelling for over a billion years.'
      ],
      ['Bật tiếng lên. Tiếng sẽ cao dần cho tới lúc chúng nhập làm một.', 'Turn the sound on. The note climbs until they become one.']
    ]
  },
  'galaxy-collision': {
    star: '#c9b8ff',
    lines: [
      [
        'Tiên Nữ và dải Ngân Hà cũng đang tiến lại gần nhau, còn vài tỷ năm nữa mới biết có chạm hay không.',
        'Andromeda and the Milky Way are drawing closer too. It will take billions of years to know whether they meet.'
      ],
      [
        'Những cái đuôi dài kia là các ngôi sao bị kéo tuột ra khỏi nhà.',
        'Those long tails are stars pulled away from home.'
      ],
      [
        'Khoảng trống giữa các ngôi sao rộng tới mức hai thiên hà có thể đi xuyên qua nhau.',
        'The gaps between stars are so wide that two galaxies can pass right through each other.'
      ]
    ]
  }
};

export function getSceneScript(presetId: string | null): SceneScript {
  return (presetId && SCENE_SCRIPTS[presetId]) || DEFAULT_SCRIPT;
}

export function getSceneLines(presetId: string | null, locale: Locale): string[] {
  return getSceneScript(presetId).lines.map((l) => l[locale === 'en' ? 1 : 0]);
}
