import { useQueryClient } from '@tanstack/react-query';
import { App, Form } from 'antd';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { partnerServiceGetPartner } from '@/services/roncin/partnerService';

export function useSeaBillContentPartyImport(
  form: ReturnType<typeof Form.useFormInstance>,
  namePathPrefix: (string | number)[],
) {
  const { message } = App.useApp();
  const importOrderId = Form.useWatch('id', { form, preserve: true });
  const importCustomerId = Form.useWatch('customerId', {
    form,
    preserve: true,
  });
  const importAgentId = Form.useWatch('foreignAgentId', {
    form,
    preserve: true,
  });
  const importShipperText = Form.useWatch([...namePathPrefix, 'shipperText'], {
    form,
    preserve: true,
  });
  const importAgentText = Form.useWatch(
    [...namePathPrefix, 'foreignAgentText'],
    { form, preserve: true },
  );
  const importRevision = useRef(0);
  useLayoutEffect(() => {
    importRevision.current += 1;
    return () => {
      importRevision.current += 1;
    };
  }, [
    form,
    importOrderId,
    importCustomerId,
    importAgentId,
    importShipperText,
    importAgentText,
  ]);
  const queryClient = useQueryClient();
  const activeRef = useRef(true);
  useEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
    };
  }, []);
  const [importingShipper, setImportingShipper] = useState(false);
  const [importingAgent, setImportingAgent] = useState(false);

  const handleImportShipperFromCustomer = async () => {
    if (!form) return;
    const customerId = form.getFieldValue('customerId');
    if (!customerId) {
      message.warning(
        '当前订单尚未选择委托客户，请先在「业务信息」中选择委托客户',
      );
      return;
    }
    try {
      setImportingShipper(true);
      const revision = importRevision.current;
      const previousText = form.getFieldValue([
        ...namePathPrefix,
        'shipperText',
      ]);
      const previousOrder = form.getFieldValue('id');
      const res = await queryClient.fetchQuery({
        queryKey: [
          'orders',
          'document-partner-import',
          { partnerId: customerId },
        ],
        queryFn: ({ signal }) =>
          partnerServiceGetPartner(
            { id: customerId },
            { signal, skipErrorHandler: true },
          ),
        staleTime: 0,
        meta: { silent: true },
      });
      if (
        !activeRef.current ||
        revision !== importRevision.current ||
        form.getFieldValue('customerId') !== customerId ||
        form.getFieldValue('id') !== previousOrder ||
        form.getFieldValue([...namePathPrefix, 'shipperText']) !== previousText
      )
        return;
      if (!res || res.success === false)
        throw new Error('获取委托客户信息失败');
      const partner = res.data;
      if (!partner) {
        message.warning('未获取到该委托客户的档案信息');
        return;
      }
      const lines: string[] = [];
      const name = partner.profile?.nameEn || partner.legalName;
      if (name) lines.push(name);
      const address =
        partner.profile?.addressEn ||
        partner.registeredAddress ||
        partner.profile?.addressDetail;
      if (address) lines.push(address);
      if (partner.contacts && partner.contacts.length > 0) {
        const c = partner.contacts[0];
        const contactParts = [c.name, c.phone, c.email].filter(Boolean);
        if (contactParts.length > 0) {
          lines.push(`TEL/CONTACT: ${contactParts.join(' ')}`);
        }
      }
      const text = lines.join('\n');
      if (!text) {
        message.warning('该委托客户未维护英文名称或地址信息');
        return;
      }
      form.setFieldValue([...namePathPrefix, 'shipperText'], text);
      message.success('已从委托客户带入发货人抬头信息');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '获取委托客户信息失败';
      if (activeRef.current) message.error(msg);
    } finally {
      if (activeRef.current) setImportingShipper(false);
    }
  };

  const handleImportForeignAgent = async () => {
    if (!form) return;
    const foreignAgentId = form.getFieldValue('foreignAgentId');
    if (!foreignAgentId) {
      message.warning(
        '当前订单尚未选择国外代理，请先在「基础信息」中选择国外代理',
      );
      return;
    }
    try {
      setImportingAgent(true);
      const revision = importRevision.current;
      const previousText = form.getFieldValue([
        ...namePathPrefix,
        'foreignAgentText',
      ]);
      const previousOrder = form.getFieldValue('id');
      const res = await queryClient.fetchQuery({
        queryKey: [
          'orders',
          'document-partner-import',
          { partnerId: foreignAgentId },
        ],
        queryFn: ({ signal }) =>
          partnerServiceGetPartner(
            { id: foreignAgentId },
            { signal, skipErrorHandler: true },
          ),
        staleTime: 0,
        meta: { silent: true },
      });
      if (
        !activeRef.current ||
        revision !== importRevision.current ||
        form.getFieldValue('foreignAgentId') !== foreignAgentId ||
        form.getFieldValue('id') !== previousOrder ||
        form.getFieldValue([...namePathPrefix, 'foreignAgentText']) !==
          previousText
      )
        return;
      if (!res || res.success === false)
        throw new Error('获取国外代理信息失败');
      const partner = res.data;
      if (!partner) {
        message.warning('未获取到该国外代理的档案信息');
        return;
      }
      const lines: string[] = [];
      const name = partner.profile?.nameEn || partner.legalName;
      if (name) lines.push(name);
      const address =
        partner.profile?.addressEn ||
        partner.registeredAddress ||
        partner.profile?.addressDetail;
      if (address) lines.push(address);
      if (partner.contacts && partner.contacts.length > 0) {
        const c = partner.contacts[0];
        const contactParts = [c.name, c.phone, c.email].filter(Boolean);
        if (contactParts.length > 0) {
          lines.push(`TEL/CONTACT: ${contactParts.join(' ')}`);
        }
      }
      const text = lines.join('\n');
      if (!text) {
        message.warning('该国外代理未维护英文名称或地址信息');
        return;
      }
      form.setFieldValue([...namePathPrefix, 'foreignAgentText'], text);
      message.success('已从订单国外代理带入抬头信息');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '获取国外代理信息失败';
      if (activeRef.current) message.error(msg);
    } finally {
      if (activeRef.current) setImportingAgent(false);
    }
  };

  return {
    importingShipper,
    importingAgent,
    handleImportShipperFromCustomer,
    handleImportForeignAgent,
  };
}
