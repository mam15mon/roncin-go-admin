import { useMemo } from 'react';
import { OrderPersonnelRole } from '@/enums.generated';
import { searchShippingLineOptions } from '@/features/master-data/shipping-lines';
import {
  PARTNER_ROLES,
  searchPartnersByRole,
  searchShippingAgentOptions,
} from '../common';
import type { OrderKindDefinition } from '../order-kinds/types';
import { airDocumentImportPatch } from '../templates/air-document-import';
import type { TemplateProps } from '../templates/types';
import { currentOption, withSeededOptions } from './formHelpers';
import type { OrderDetailData } from './types';
import type { OrderDetailFormState } from './useOrderDetailFormState';

type Options = {
  definition?: OrderKindDefinition;
  data: OrderDetailData;
  form: OrderDetailFormState;
  canReadPartners: boolean;
  canReadPersonnel: boolean;
  canSearchPersonnel: boolean;
  readonly: boolean;
  onOrderDataChanged: TemplateProps['onOrderDataChanged'];
};

export function useOrderDetailSections({
  definition,
  data: {
    order,
    personnel,
    cargoCategoryOptions,
    locationOptions,
    searchLocations,
    currencyOptions,
    containerSpecOptions,
    personnelOptions,
  },
  form: { formRef, templateActionsRef, currentDocuments },
  canReadPartners,
  canReadPersonnel,
  canSearchPersonnel,
  readonly,
  onOrderDataChanged,
}: Options) {
  // 复用与新建页 100% 相同的一套分节构建器（传入 isDetail: true）
  // 服务端已把当前订单各引用的展示名随聚合返回；将其注入各候选项入口，
  // 保证首批候选缺失时 Select 仍显示名称而非原始 ID（与 SeaCarrierField 同范式）。
  const customerOption = currentOption(order?.customerId, order?.customerName);
  const bookingAgentOption = currentOption(
    order?.bookingAgentId,
    order?.bookingAgentName,
  );
  const foreignAgentOption = currentOption(
    order?.foreignAgentId,
    order?.foreignAgentName,
  );
  const shippingAgentOption = currentOption(
    order?.shippingAgentId,
    order?.shippingAgentName,
  );
  const shippingLineOption = currentOption(
    order?.shippingLineId,
    order?.shippingLineName,
  );
  const locationSeedOptions = [
    currentOption(order?.originLocationId, order?.originLocationName),
    currentOption(order?.destinationLocationId, order?.destinationLocationName),
    currentOption(order?.dischargeLocationId, order?.dischargeLocationName),
    currentOption(order?.transitLocationId, order?.transitLocationName),
  ].filter(
    (option): option is { label: string; value: string } =>
      option !== undefined &&
      !locationOptions.some((item) => item.value === option.value),
  );
  const seededLocationOptions = [...locationOptions, ...locationSeedOptions];
  const customerSeeds = customerOption ? [customerOption] : [];
  const bookingAgentSeeds = bookingAgentOption ? [bookingAgentOption] : [];
  const foreignAgentSeeds = foreignAgentOption ? [foreignAgentOption] : [];
  const partnerOptions = (
    role: number,
    seeds: Array<{ label: string; value: string }>,
  ) =>
    canReadPartners
      ? withSeededOptions(
          (keyword, requestOptions) =>
            searchPartnersByRole(role, keyword, requestOptions),
          seeds,
        )
      : async () => seeds;
  const shippingAgentSeeds = shippingAgentOption ? [shippingAgentOption] : [];
  const shippingLineSeeds = shippingLineOption ? [shippingLineOption] : [];
  const creatorUserId = personnel.find(
    (item) => item.role === OrderPersonnelRole.ORDER_PERSONNEL_ROLE_CREATOR,
  )?.userId;
  const templateProps = useMemo<TemplateProps>(
    () => ({
      businessType: definition?.businessType,
      orderKind: definition?.kind,
      cargoCategoryOptions,
      locationOptions: seededLocationOptions,
      searchLocations: withSeededOptions(searchLocations, locationSeedOptions),
      currencyOptions,
      containerSpecOptions,
      isDetail: true,
      organizationId: order?.organizationId,
      seaHouseOrderSourceOrderId: order?.id,
      seaDocuments: currentDocuments,
      airTransportSnapshot: order?.airExport?.master,
      onAirDocumentImport: (...args) =>
        templateActionsRef.current?.applyValues(
          airDocumentImportPatch(...args),
        ),
      searchCustomers: partnerOptions(PARTNER_ROLES.CUSTOMER, customerSeeds),
      searchShippingLines: withSeededOptions(
        searchShippingLineOptions,
        shippingLineSeeds,
      ),
      searchBookingAgents: partnerOptions(
        PARTNER_ROLES.SUPPLIER,
        bookingAgentSeeds,
      ),
      searchForeignAgents: partnerOptions(
        PARTNER_ROLES.FOREIGN_AGENT,
        foreignAgentSeeds,
      ),
      searchShippingAgents: withSeededOptions(
        searchShippingAgentOptions,
        shippingAgentSeeds,
      ),
      setCustomerCode: (code?: string) =>
        formRef.current?.setFieldValue('customerCode', code ?? ''),
      personnelOptions,
      // 创建人可能已停用或不在可选人员中，姓名使用订单详情的只读投影。
      creator: creatorUserId
        ? { userId: creatorUserId, displayName: order?.creatorName ?? '' }
        : undefined,
      personnelReadonly: !canSearchPersonnel,
      readonly,
      onOrderDataChanged,
    }),
    [
      currentDocuments,
      definition,
      readonly,
      onOrderDataChanged,
      formRef,
      templateActionsRef,
      cargoCategoryOptions,
      seededLocationOptions,
      locationSeedOptions,
      searchLocations,
      currencyOptions,
      containerSpecOptions,
      personnelOptions,
      creatorUserId,
      order?.creatorName,
      canSearchPersonnel,
      canReadPartners,
      order?.organizationId,
      order?.terminationStatus,
      order?.id,
      customerSeeds,
      bookingAgentSeeds,
      foreignAgentSeeds,
      shippingAgentSeeds,
      shippingLineSeeds,
    ],
  );

  const formSections = useMemo(
    () =>
      (definition?.form.buildSections(templateProps) ?? []).filter(
        (section) => section.key !== 'internalPersonnel' || canReadPersonnel,
      ),
    [definition, templateProps, canReadPersonnel],
  );

  return { templateProps, formSections };
}
