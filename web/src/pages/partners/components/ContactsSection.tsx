import { Space } from 'antd';
import type React from 'react';
import { SectionCard } from '@/components/ui';
import ContactCardList, { type ContactItem } from './ContactCardList';

type ContactsSectionProps = {
  collapsed: boolean;
  onCollapseChange: (collapsed: boolean) => void;
  contacts: ContactItem[];
  onChange: React.Dispatch<React.SetStateAction<ContactItem[]>>;
};

/** 联系方式分节 */
export default function ContactsSection({
  collapsed,
  onCollapseChange,
  contacts,
  onChange,
}: ContactsSectionProps) {
  const count = contacts.length;

  return (
    <SectionCard
      key="contacts"
      id="section-contacts"
      sectionKey="contacts"
      title={
        <Space size={8} align="center">
          <span>联系方式</span>
          {count !== undefined && (
            <span
              style={{
                backgroundColor: '#f1f5f9',
                color: '#475569',
                fontSize: 11,
                lineHeight: '18px',
                borderRadius: 10,
                padding: '0 7px',
                fontWeight: 500,
              }}
            >
              {count}
            </span>
          )}
        </Space>
      }
      collapsible
      collapsed={collapsed}
      onCollapseChange={onCollapseChange}
    >
      <ContactCardList contacts={contacts} onChange={onChange} />
    </SectionCard>
  );
}
