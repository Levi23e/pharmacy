
# PART 2. PROCESS AND SYSTEM DESIGN

## 2.1. Core Business Process

The main business process selected for automation is medicine sales and inventory management.

Currently, employees manually check medicine availability, calculate purchase totals, record sales, and update inventory information. This process may lead to delays and inaccurate stock records.

The proposed Pharmacy Management Information System (PMIS) will automate the main steps of this process. Employees will be able to search for medicines, check availability, register sales, and generate receipts. The system will automatically update inventory quantities after each completed sale.

The system will also monitor stock levels and medicine expiration dates.

## 2.2. AS-IS and TO-BE Process Analysis

### AS-IS Process

The current process is based on manual operations:

1. A customer asks for a medicine.
2. An employee manually checks its availability.
3. If the medicine is available, the employee calculates the purchase total.
4. The employee records the sale.
5. The employee manually updates the inventory.
6. If the medicine is unavailable, the customer is informed.

Main problems:
- Manual inventory checking takes additional time.
- Stock information may not be updated immediately.
- Employees may overlook expiration dates.
- Management has limited access to sales information.

### TO-BE Process

The proposed system will improve the process:

1. A customer requests a medicine.
2. The employee searches for the medicine in PMIS.
3. The system checks its availability.
4. If the medicine is available, the employee registers the sale.
5. The system calculates the total purchase amount.
6. The system saves the transaction in the database.
7. The inventory quantity is automatically decreased.
8. The system checks whether the remaining quantity is below the minimum stock level.
9. If necessary, the system generates a low-stock alert.
10. The employee provides the receipt to the customer.

Expected improvements:
- Faster sales processing.
- More accurate inventory information.
- Automatic stock updates.
- Better monitoring of medicine availability.
- Easier access to business information.

## 2.3. Information Systems Used

The proposed PMIS will support several types of information systems.

| IS Type | Purpose in MedLife Pharmacy |
|---|---|
| TPS (Transaction Processing System) | Records medicine sales and updates inventory quantities. |
| MIS (Management Information System) | Generates daily, weekly, and monthly sales and inventory reports. |
| DSS (Decision Support System) | Helps management identify low-stock products and make purchasing decisions. |
| ERP (Enterprise Resource Planning) | Not implemented in the prototype; could support integration of business operations in the future. |
| CRM (Customer Relationship Management) | Not implemented in the prototype; could support customer history and loyalty management in the future. |
| SCM (Supply Chain Management) | Not implemented in the prototype; could support supplier and delivery coordination in the future. |

The main information systems implemented in the prototype will be TPS, MIS, and basic DSS functionality.

## 2.4. Database Design

The PMIS will use a relational PostgreSQL database.

The database will contain six main tables:

1. Medicines
2. Suppliers
3. Customers
4. Employees
5. Sales
6. Sale_Items

### Table Description

**Medicines**
- medicine_id (Primary Key)
- name
- category
- price
- quantity
- min_stock
- expiration_date
- supplier_id (Foreign Key)

**Suppliers**
- supplier_id (Primary Key)
- supplier_name
- phone
- email

**Customers**
- customer_id (Primary Key)
- customer_name
- phone

**Employees**
- employee_id (Primary Key)
- employee_name
- role
- username

**Sales**
- sale_id (Primary Key)
- sale_date
- employee_id (Foreign Key)
- customer_id (Foreign Key)
- total_amount

**Sale_Items**
- sale_item_id (Primary Key)
- sale_id (Foreign Key)
- medicine_id (Foreign Key)
- quantity
- unit_price

### Database Relationships

- One supplier can provide many medicines.
- One employee can process many sales.
- One customer can make many purchases.
- One sale can contain multiple sale items.
- One medicine can appear in multiple sale items.

## 2.5. System Architecture

The proposed system will use a three-layer architecture:

1. Presentation Layer: Streamlit web interface used by pharmacy employees and managers.
2. Application Layer: Python application logic responsible for sales processing, inventory management, and business rules.
3. Data Layer: PostgreSQL database that stores medicines, suppliers, customers, employees, and sales transactions.

The system will also include a data analysis module for generating reports and supporting demand forecasting.

For the academic prototype, the application and database will run locally. Cloud deployment may be considered in the future.

## 2.6. Development Approach

The project will follow an iterative development approach based on Agile principles.

The system will be developed in several stages:

1. Requirements analysis and system design.
2. Database creation and configuration.
3. Development of medicine inventory functionality.
4. Development of sales processing.
5. Implementation of reports and dashboard.
6. Testing and improvements.

This approach allows the team to develop and test individual modules before integrating them into the complete system.

## 2.7. Implementation Plan

| Phase | Activities | Responsible Role | Estimated Duration |
|---|---|---|---|
| 1. Analysis | Business analysis and requirements | Business Analyst | Week 1 |
| 2. Design | BPMN, ERD, and architecture | System Designer | Week 1 |
| 3. Development | Database and application development | Developer | Weeks 2–3 |
| 4. Analytics | SQL queries and BI dashboard | Data and AI Specialist | Week 4 |
| 5. AI and Testing | Demand forecasting and system testing | Data and AI Specialist / Developer | Week 5 |
| 6. Finalization | Documentation and presentation | All team members | Week 5 |

## 2.8. Estimated Budget

The following is a preliminary academic estimate for developing a small prototype. It is not a real commercial implementation quote.

| Expense | Estimated Cost |
|---|---:|
| Software tools | 0 KZT |
| Local development environment | 0 KZT |
| Testing and data preparation | 10,000 KZT |
| Training materials | 5,000 KZT |
| Contingency | 10,000 KZT |
| **Total** | **25,000 KZT** |

The project will primarily use free and open-source technologies.

## 2.9. Project Risks and Mitigation

| Risk | Possible Impact | Mitigation |
|---|---|---|
| Incorrect or incomplete data | Inaccurate inventory and reports | Validate data and perform regular checks. |
| Database failure | Loss of business information | Create regular database backups. |
| Development and integration issues | Delays in project completion | Test each module separately before integration. |

## 2.10. Conclusion

The proposed PMIS will improve the main operational processes of MedLife Pharmacy by automating medicine sales, inventory updates, and business reporting.

The system will provide employees with more accurate inventory information and help management make better purchasing decisions. The proposed architecture and database design will serve as the foundation for the working prototype.
s