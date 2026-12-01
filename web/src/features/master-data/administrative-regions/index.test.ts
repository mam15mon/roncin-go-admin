import { describe, expect, it } from 'vitest';
import {
  buildAdministrativeRegionTree,
  splitRegionPath,
  toRegionPath,
} from './index';

const hebei = { code: '130000000000', name: '河北省', level: 1, enabled: true };
const shijiazhuang = {
  code: '130100000000',
  name: '石家庄市',
  level: 2,
  parentCode: hebei.code,
  enabled: true,
};
const changan = {
  code: '130102000000',
  name: '长安区',
  level: 3,
  parentCode: shijiazhuang.code,
  enabled: true,
};
const qiaoxi = {
  code: '130104000000',
  name: '桥西区',
  level: 3,
  parentCode: shijiazhuang.code,
};
const disabledDistrict = {
  code: '130105000000',
  name: '新华区',
  level: 3,
  parentCode: shijiazhuang.code,
  enabled: false,
};

const tianjin = {
  code: '120000000000',
  name: '天津市',
  level: 1,
  enabled: true,
};
const heping = {
  code: '120101000000',
  name: '和平区',
  level: 3,
  parentCode: tianjin.code,
  enabled: true,
};

const hainan = {
  code: '460000000000',
  name: '海南省',
  level: 1,
  enabled: true,
};
const haikou = {
  code: '460100000000',
  name: '海口市',
  level: 2,
  parentCode: hainan.code,
  enabled: true,
};
const xiuying = {
  code: '460105000000',
  name: '秀英区',
  level: 3,
  parentCode: haikou.code,
  enabled: true,
};
const dingan = {
  code: '469021000000',
  name: '定安县',
  level: 3,
  parentCode: hainan.code,
  enabled: true,
};

describe('行政区划树', () => {
  it('普通省按父编码构造三级选项，按编码排序并排除明确停用记录', () => {
    const { options, byCode } = buildAdministrativeRegionTree([
      disabledDistrict,
      qiaoxi,
      shijiazhuang,
      hebei,
      changan,
    ]);

    expect(options).toEqual([
      {
        value: hebei.code,
        label: '河北省',
        level: 1,
        children: [
          {
            value: shijiazhuang.code,
            label: '石家庄市',
            level: 2,
            children: [
              { value: changan.code, label: '长安区', level: 3 },
              { value: qiaoxi.code, label: '桥西区', level: 3 },
            ],
          },
        ],
      },
    ]);
    expect(byCode.get(qiaoxi.code)).toBe(qiaoxi);
    expect(byCode.has(disabledDistrict.code)).toBe(false);
  });

  it('直辖市和海南的省直辖县直接挂到省级节点，与地级市分支共存', () => {
    const { options } = buildAdministrativeRegionTree([
      hainan,
      dingan,
      xiuying,
      haikou,
      heping,
      tianjin,
    ]);

    expect(options).toEqual([
      {
        value: tianjin.code,
        label: '天津市',
        level: 1,
        children: [{ value: heping.code, label: '和平区', level: 3 }],
      },
      {
        value: hainan.code,
        label: '海南省',
        level: 1,
        children: [
          {
            value: haikou.code,
            label: '海口市',
            level: 2,
            children: [{ value: xiuying.code, label: '秀英区', level: 3 }],
          },
          { value: dingan.code, label: '定安县', level: 3 },
        ],
      },
    ]);
  });
});

describe('行政区划地址路径', () => {
  const { byCode } = buildAdministrativeRegionTree([
    hebei,
    shijiazhuang,
    changan,
    tianjin,
    heping,
    hainan,
    haikou,
    xiuying,
    dingan,
  ]);

  it.each([
    [hebei.code, shijiazhuang.code, changan.code],
    [tianjin.code, '', heping.code],
    [hainan.code, haikou.code, xiuying.code],
    [hainan.code, '', dingan.code],
  ])(
    '按真实层级拆分并回显 %s / %s / %s',
    (provinceCode, cityCode, districtCode) => {
      const path = [provinceCode, cityCode || districtCode];
      if (cityCode) path.push(districtCode);
      const address = { provinceCode, cityCode, districtCode };

      expect(splitRegionPath(path, byCode)).toEqual(address);
      expect(toRegionPath(address)).toEqual(path);
    },
  );

  it('索引未就绪时按位置拆分，已命中的区县优先使用真实层级', () => {
    expect(splitRegionPath(['p', 'c', 'd'], new Map())).toEqual({
      provinceCode: 'p',
      cityCode: 'c',
      districtCode: 'd',
    });
    expect(splitRegionPath(['p', heping.code], byCode)).toEqual({
      provinceCode: 'p',
      cityCode: '',
      districtCode: heping.code,
    });
  });

  it('清空选项时返回空字段，空地址没有回显路径', () => {
    expect(splitRegionPath(undefined, byCode)).toEqual({
      provinceCode: '',
      cityCode: '',
      districtCode: '',
    });
    expect(toRegionPath()).toBeUndefined();
    expect(
      toRegionPath({ provinceCode: '', districtCode: '' }),
    ).toBeUndefined();
  });
});
