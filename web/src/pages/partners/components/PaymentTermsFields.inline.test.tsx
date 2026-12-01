import { ProForm } from '@ant-design/pro-components';
import { renderWithApp } from '@root/tests/renderWithApp';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import PaymentTermsFields, {
  type PaymentTermsFormValues,
  paymentTermsFromForm,
} from './PaymentTermsFields';

it('横排收款约定可切换三种状态，天数必填，提交保留未约定和现结的差异', async () => {
  const onSubmit = vi.fn<(payload: API.PartnerSettlementRuleInput) => void>();
  renderWithApp(
    <ProForm<PaymentTermsFormValues>
      layout="horizontal"
      initialValues={{ paymentTermsMode: 'none' }}
      submitter={false}
      onFinish={(values) => onSubmit(paymentTermsFromForm(values, 'CNY'))}
    >
      <PaymentTermsFields baseCurrency="CNY" layout="inline" />
      <button type="submit">提交收款约定</button>
    </ProForm>,
    { motion: false },
  );

  const none = screen.getByRole('radio', { name: '未约定' });
  const cash = screen.getByRole('radio', { name: '现结' });
  const withDays = screen.getByRole('radio', { name: '建账后 N 天' });
  const submit = screen.getByRole('button', { name: '提交收款约定' });
  expect(none).toBeChecked();
  expect(
    screen.queryByRole('spinbutton', { name: '天数' }),
  ).not.toBeInTheDocument();

  fireEvent.click(cash);
  expect(cash).toBeChecked();
  fireEvent.click(submit);
  await waitFor(() =>
    expect(onSubmit).toHaveBeenNthCalledWith(1, { paymentTermsDays: 0 }),
  );

  fireEvent.click(withDays);
  expect(withDays).toBeChecked();
  const days = screen.getByRole('spinbutton', { name: '天数' });
  fireEvent.click(submit);
  expect(await screen.findByText('请填写收款天数')).toBeVisible();
  expect(onSubmit).toHaveBeenCalledTimes(1);

  fireEvent.change(days, { target: { value: '30' } });
  fireEvent.blur(days);
  fireEvent.click(submit);
  await waitFor(() =>
    expect(onSubmit).toHaveBeenNthCalledWith(2, { paymentTermsDays: 30 }),
  );

  fireEvent.click(none);
  expect(none).toBeChecked();
  expect(
    screen.queryByRole('spinbutton', { name: '天数' }),
  ).not.toBeInTheDocument();
  fireEvent.click(submit);
  await waitFor(() => expect(onSubmit).toHaveBeenNthCalledWith(3, {}));
});
