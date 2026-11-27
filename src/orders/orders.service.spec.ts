import { Test, TestingModule } from '@nestjs/testing';
import { OrdersService } from './service/orders.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Order } from './entities/order.entity';
import { Product } from '../products/entities/product.entity';
import { NotFoundException } from '@nestjs/common';

// 1. Simulamos la Base de Datos (Mocks de Repositorios)
const mockOrderRepository = {
  findOne: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
  find: jest.fn(),
};

const mockProductRepository = {
  find: jest.fn(),
};

describe('OrdersService', () => {
  let service: OrdersService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        // Inyectamos los repositorios falsos para que no intente usar PostgreSQL/MySQL
        { provide: getRepositoryToken(Order), useValue: mockOrderRepository },
        {
          provide: getRepositoryToken(Product),
          useValue: mockProductRepository,
        },
      ],
    })
      .useMocker(() => ({}))
      .compile();

    service = module.get<OrdersService>(OrdersService);
  });

  it('debería estar definido', () => {
    expect(service).toBeDefined();
  });

  describe('findOne', () => {
    it('debería retornar una orden si esta existe y pertenece al usuario', async () => {
      const expectedOrder = { id: 1, userId: 1, totalAmount: 100 };

      // Simulamos que la base de datos sí encontró el registro
      mockOrderRepository.findOne.mockResolvedValue(expectedOrder);

      const result = await service.findOne(1, 1);

      expect(result).toEqual(expectedOrder);
      expect(mockOrderRepository.findOne).toHaveBeenCalledWith({
        where: { id: 1, userId: 1 },
        relations: ['items', 'items.product'],
      });
    });

    it('debería lanzar NotFoundException si la orden no existe', async () => {
      // Simulamos que la base de datos devolvió null
      mockOrderRepository.findOne.mockResolvedValue(null);

      // Verificamos que al ejecutar la función, lance el error correcto
      await expect(service.findOne(99, 1)).rejects.toThrow(NotFoundException);
    });
  });
  it('retains the owner filter when listing by reservation', async () => {
    mockOrderRepository.find.mockResolvedValue([]);
    await service.findAll(7, 12);
    expect(mockOrderRepository.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 7, reservationId: 12 } }),
    );
  });
  it('returns complete administrative order data including archived reservations without exposing credentials', async () => {
    mockOrderRepository.find.mockResolvedValue([
      {
        id: 89,
        userId: 7,
        totalAmount: 123,
        status: 'paid',
        paymentMethod: 'card',
        shippingAddress: 'Direccion completa',
        city: 'Lima',
        phone: '999888777',
        user: {
          id: 7,
          name: 'Cliente',
          email: 'client@example.com',
          password: 'secret-hash',
        },
        reservationId: 66,
        reservation: {
          id: 66,
          status: 'completed',
          adminArchivedAt: new Date(),
          eventDate: '2026-12-20',
          serviceStartTime: '15:30',
          guestsCount: 20,
          additionalNotes: 'Nota completa de cocina',
        },
        items: [
          {
            id: 1,
            productId: 'product-1',
            quantity: 2,
            price: 50,
            product: { name: 'Menu', category: { name: 'Buffet' } },
          },
        ],
      },
    ]);
    const result = await service.findAllAdmin();
    expect(result[0]).toMatchObject({
      id: 89,
      reservationId: 66,
      totalAmount: 123,
      guestsCount: 20,
      serviceStartTime: '15:30',
      reservation: { id: 66, status: 'completed' },
      items: [{ name: 'Menu', category: 'Buffet', quantity: 2, subtotal: 100 }],
    });
    expect(JSON.stringify(result)).not.toContain('secret-hash');
    expect(mockOrderRepository.find).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: {} }),
    );
  });
});
