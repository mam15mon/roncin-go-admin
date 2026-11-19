import type { ProColumns } from '@ant-design/pro-components';
import { ProFormDigit, ProFormText } from '@ant-design/pro-components';
import { useQueryClient } from '@tanstack/react-query';
import { App } from 'antd';
import React, { forwardRef } from 'react';
import { CollapsibleNotesField } from '@/components/ui';
import {
  type SubEntityDrawerRef,
  SubEntityDrawerTemplate,
} from '@/components/ui/sub-entity-drawer';
import { OrderBusinessType } from '@/enums.generated';
import {
  orderCargoItemServiceAddCargoItem,
  orderCargoItemServiceListCargoItems,
  orderCargoItemServiceRemoveCargoItem,
  orderCargoItemServiceUpdateCargoItem,
} from '@/services/roncin/orderCargoItemService';
import { isWriteResponse } from '@/utils/api';
import { formatDate } from '@/utils/format';
import AirCargoDimensionsAssist from './AirCargoDimensionsAssist';

export type CargoItemDrawerRef = SubEntityDrawerRef<API.Order>;

type CargoItemDrawerProps = {
  canCreate: boolean;
  canUpdate: boolean;
  canRemove: boolean;
  onChanged?: (order: API.Order) => void;
};

type CargoItemFormValues = {
  cargoName: string;
  packageCount: number;
  grossWeightKg: number;
  volumeCbm: number;
  netWeightKg?: number;
  note?: string;
};

const columns: ProColumns<API.OrderCargoItem>[] = [
  {
    title: '货物名称',
    dataIndex: 'cargoName',
    ellipsis: true,
    render: (_, record) => record.cargoName || '-',
  },
  {
    title: '件数',
    dataIndex: 'packageCount',
    width: 100,
    render: (_, record) => record.packageCount ?? '-',
  },
  {
    title: '毛重(KG)',
    dataIndex: 'grossWeightKg',
    width: 120,
    render: (_, record) => record.grossWeightKg ?? '-',
  },
  {
    title: '体积(CBM)',
    dataIndex: 'volumeCbm',
    width: 120,
    render: (_, record) => record.volumeCbm ?? '-',
  },
  {
    title: '净重(KG)',
    dataIndex: 'netWeightKg',
    width: 120,
    render: (_, record) =>
      record.netWeightKg !== undefined && record.netWeightKg !== null
        ? record.netWeightKg
        : '-',
  },
  {
    title: '备注',
    dataIndex: 'note',
    ellipsis: true,
    render: (_, record) => record.note || '-',
  },
  {
    title: '创建时间',
    dataIndex: 'createdAt',
    valueType: 'dateTime',
    width: 180,
    render: (_, record) => formatDate(record.createdAt),
  },
];

const CargoItemDrawer = forwardRef<CargoItemDrawerRef, CargoItemDrawerProps>(
  function CargoItemDrawer(
    { canCreate, canUpdate, canRemove, onChanged },
    ref,
  ) {
    const { message } = App.useApp();
    const queryClient = useQueryClient();
    const refreshWeightsAfterWrite = async <T,>(
      order: API.Order,
      pending: Promise<T>,
      requireId = true,
    ): Promise<T> => {
      const response = await pending;
      if (isWriteResponse(response, requireId)) {
        if (
          order.businessType === OrderBusinessType.BUSINESS_TYPE_AE ||
          order.businessType === OrderBusinessType.BUSINESS_TYPE_AI
        )
          await queryClient.invalidateQueries({ queryKey: ['air-weight'] });
        onChanged?.(order);
      }
      return response;
    };
    return (
      <SubEntityDrawerTemplate<
        API.OrderCargoItem,
        API.Order,
        CargoItemFormValues
      >
        ref={ref}
        entityName="货物明细"
        drawerTitle={(order) =>
          order ? `订单货物明细 - ${order.orderNo || order.id}` : '订单货物明细'
        }
        canCreate={canCreate}
        canUpdate={canUpdate}
        canRemove={canRemove}
        columns={columns}
        fetchList={(order) =>
          orderCargoItemServiceListCargoItems({
            orderId: order.id as string,
          })
        }
        createItem={(values, order) => {
          if (!canCreate) return Promise.resolve(false);
          return refreshWeightsAfterWrite(
            order,
            orderCargoItemServiceAddCargoItem(
              { orderId: order.id as string },
              {
                orderId: order.id as string,
                cargoName: values.cargoName.trim(),
                packageCount: Number(values.packageCount),
                grossWeightKg: Number(values.grossWeightKg),
                volumeCbm: Number(values.volumeCbm),
                netWeightKg:
                  values.netWeightKg !== undefined &&
                  values.netWeightKg !== null
                    ? Number(values.netWeightKg)
                    : undefined,
                note: values.note?.trim() || undefined,
              },
            ),
          );
        }}
        updateItem={(record, values, order) => {
          if (!canUpdate) return Promise.resolve(false);
          return refreshWeightsAfterWrite(
            order,
            orderCargoItemServiceUpdateCargoItem(
              {
                orderId: order.id as string,
                id: record.id as string,
              },
              {
                id: record.id as string,
                orderId: order.id as string,
                cargoName: values.cargoName.trim(),
                packageCount: Number(values.packageCount),
                grossWeightKg: Number(values.grossWeightKg),
                volumeCbm: Number(values.volumeCbm),
                netWeightKg:
                  values.netWeightKg !== undefined &&
                  values.netWeightKg !== null
                    ? Number(values.netWeightKg)
                    : undefined,
                note: values.note?.trim() || undefined,
                expectedVersion: String(record.version ?? '1'),
              },
            ),
          );
        }}
        removeItem={(record, order) => {
          if (!canRemove) return Promise.resolve(false);
          const version = Number(record.version);
          if (!Number.isSafeInteger(version) || version <= 0) {
            const error = new Error('货物记录版本缺失，请刷新后重试');
            message.error(error.message);
            return Promise.resolve(false);
          }
          return refreshWeightsAfterWrite(
            order,
            orderCargoItemServiceRemoveCargoItem({
              orderId: order.id as string,
              id: record.id as string,
              expectedVersion: String(record.version),
            }),
            false,
          );
        }}
        initialValues={(editing) =>
          editing
            ? {
                cargoName: editing.cargoName ?? '',
                packageCount: editing.packageCount ?? 1,
                grossWeightKg: editing.grossWeightKg ?? 0,
                volumeCbm: editing.volumeCbm ?? 0,
                netWeightKg: editing.netWeightKg,
                note: editing.note,
              }
            : {
                cargoName: '',
                packageCount: 1,
                grossWeightKg: 0,
                volumeCbm: 0,
              }
        }
        renderFormItems={(_item, _form, order) => (
          <>
            <ProFormText
              name="cargoName"
              label="货物名称"
              placeholder="请输入货名"
              rules={[{ required: true, message: '请输入货名' }]}
            />
            <ProFormDigit
              name="packageCount"
              label="件数"
              min={1}
              fieldProps={{ precision: 0 }}
              placeholder="请输入件数"
              rules={[{ required: true, message: '请输入件数' }]}
            />
            <ProFormDigit
              name="grossWeightKg"
              label="毛重 (KG)"
              min={0.001}
              placeholder="请输入毛重"
              rules={[{ required: true, message: '请输入毛重' }]}
            />
            <ProFormDigit
              name="volumeCbm"
              label="体积 (CBM)"
              min={0.001}
              placeholder="请输入体积"
              rules={[{ required: true, message: '请输入体积' }]}
            />
            {(order?.businessType === OrderBusinessType.BUSINESS_TYPE_AE ||
              order?.businessType === OrderBusinessType.BUSINESS_TYPE_AI) && (
              <AirCargoDimensionsAssist />
            )}
            <ProFormDigit
              name="netWeightKg"
              label="净重 (KG)"
              min={0.001}
              placeholder="请输入净重 (可选)"
            />
            <CollapsibleNotesField
              name="note"
              label="备注说明"
              placeholder="请输入备注 (可选)"
              maxLength={500}
            />
          </>
        )}
      />
    );
  },
);

export default CargoItemDrawer;
