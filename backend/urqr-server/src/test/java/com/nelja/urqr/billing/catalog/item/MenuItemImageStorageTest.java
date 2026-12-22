package com.nelja.urqr.billing.catalog.item;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.ResultSet;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.AdditionalMatchers.aryEq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MenuItemImageStorageTest {
    @TempDir Path directory;

    @Test
    void storesAndReadsValidatedPngWithStablePublicUrl() throws Exception {
        byte[] png = pngBytes();
        MenuItemImageStorage storage = new MenuItemImageStorage(directory.toString());

        MenuItemImageStorage.StoredImage stored = storage.store(
                new MockMultipartFile("file", "dish.png", "image/png", png));
        MenuItemImageStorage.ImageContent loaded = storage.read(
                stored.imageUrl().substring("/api/v1/public/menu-images/".length()));

        assertEquals("image/png", stored.mediaType().toString());
        assertEquals("image/png", loaded.mediaType().toString());
        assertTrue(stored.imageUrl().matches("/api/v1/public/menu-images/[0-9a-fA-F-]{36}\\.png"));
        assertArrayEquals(png, loaded.bytes());
        try (var files = Files.list(directory)) {
            assertEquals(1, files.count());
        }

        storage.delete(stored.imageUrl());
        assertThrows(ResponseStatusException.class,
                () -> storage.read(stored.imageUrl().substring("/api/v1/public/menu-images/".length())));
    }

    @Test
    void rejectsUnsupportedOrForgedImageContent() {
        MenuItemImageStorage storage = new MenuItemImageStorage(directory.toString());
        MockMultipartFile forged = new MockMultipartFile("file", "dish.png", "image/png",
                "not an image".getBytes(java.nio.charset.StandardCharsets.UTF_8));

        ResponseStatusException error = assertThrows(ResponseStatusException.class, () -> storage.store(forged));

        assertEquals(HttpStatus.BAD_REQUEST, error.getStatusCode());
    }

    @Test
    @SuppressWarnings("unchecked")
    void storesImageBytesInDatabaseAndServesThemFromDatabase() throws Exception {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        byte[] png = pngBytes();
        MenuItemImageStorage storage = new MenuItemImageStorage(directory.toString(), jdbc);
        when(jdbc.query(anyString(), any(RowMapper.class), anyString())).thenAnswer(invocation -> {
            RowMapper<MenuItemImageStorage.ImageContent> mapper = invocation.getArgument(1);
            ResultSet row = mock(ResultSet.class);
            when(row.getBytes("image_data")).thenReturn(png);
            when(row.getString("media_type")).thenReturn("image/png");
            return java.util.List.of(mapper.mapRow(row, 0));
        });

        MenuItemImageStorage.StoredImage stored = storage.store(
                new MockMultipartFile("file", "dish.png", "image/png", png));
        MenuItemImageStorage.ImageContent loaded = storage.read(
                stored.imageUrl().substring("/api/v1/public/menu-images/".length()));

        verify(jdbc).update(anyString(), anyString(), eq("image/png"), aryEq(png));
        assertEquals("image/png", loaded.mediaType().toString());
        assertArrayEquals(png, loaded.bytes());
        try (var files = Files.list(directory)) {
            assertEquals(0, files.count());
        }
    }

    private static byte[] pngBytes() throws Exception {
        BufferedImage image = new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB);
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        ImageIO.write(image, "png", output);
        return output.toByteArray();
    }
}
