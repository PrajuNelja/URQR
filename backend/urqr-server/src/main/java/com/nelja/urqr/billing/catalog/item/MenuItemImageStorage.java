package com.nelja.urqr.billing.catalog.item;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Iterator;
import java.util.Locale;
import java.util.UUID;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.BAD_REQUEST;
import static org.springframework.http.HttpStatus.INTERNAL_SERVER_ERROR;
import static org.springframework.http.HttpStatus.NOT_FOUND;

/** Stores validated menu photos outside the database and provides stable public URLs for them. */
@Component
public class MenuItemImageStorage {
    public static final long MAX_IMAGE_BYTES = 5L * 1024 * 1024;
    private static final long MAX_IMAGE_PIXELS = 24_000_000L;
    private static final int MAX_IMAGE_DIMENSION = 8_000;
    private static final String PUBLIC_PREFIX = "/api/v1/public/menu-images/";
    private static final String IMAGE_NAME_PATTERN = "^[0-9a-fA-F-]{36}\\.(jpg|png|gif)$";

    private final Path directory;

    public MenuItemImageStorage(
            @Value("${urqr.menu-images.directory:./uploads/menu-images}") String directory) {
        this.directory = Path.of(directory).toAbsolutePath().normalize();
    }

    public StoredImage store(MultipartFile upload) {
        if (upload == null || upload.isEmpty()) {
            throw new ResponseStatusException(BAD_REQUEST, "Choose an image to upload");
        }
        if (upload.getSize() > MAX_IMAGE_BYTES) {
            throw new ResponseStatusException(BAD_REQUEST, "Menu images must be 5 MB or smaller");
        }

        try {
            byte[] bytes = upload.getBytes();
            if (bytes.length > MAX_IMAGE_BYTES) {
                throw new ResponseStatusException(BAD_REQUEST, "Menu images must be 5 MB or smaller");
            }
            ImageFormat format = detectFormat(bytes);
            String fileName = UUID.randomUUID() + "." + format.extension();
            Files.createDirectories(directory);
            Path target = resolve(fileName);
            Path temporary = Files.createTempFile(directory, "menu-image-", ".tmp");
            try {
                Files.write(temporary, bytes);
                try {
                    Files.move(temporary, target, StandardCopyOption.ATOMIC_MOVE);
                } catch (AtomicMoveNotSupportedException ignored) {
                    Files.move(temporary, target, StandardCopyOption.REPLACE_EXISTING);
                }
            } finally {
                Files.deleteIfExists(temporary);
            }
            return new StoredImage(PUBLIC_PREFIX + fileName, format.mediaType());
        } catch (ResponseStatusException invalid) {
            throw invalid;
        } catch (IOException failure) {
            throw new ResponseStatusException(INTERNAL_SERVER_ERROR, "Could not store menu image", failure);
        }
    }

    public ImageContent read(String imageName) {
        if (imageName == null || !imageName.matches(IMAGE_NAME_PATTERN)) {
            throw new ResponseStatusException(NOT_FOUND, "Menu image not found");
        }
        ImageFormat format = ImageFormat.fromExtension(imageName.substring(imageName.lastIndexOf('.') + 1));
        try {
            return new ImageContent(Files.readAllBytes(resolve(imageName)), format.mediaType());
        } catch (java.nio.file.NoSuchFileException missing) {
            throw new ResponseStatusException(NOT_FOUND, "Menu image not found");
        } catch (IOException failure) {
            throw new ResponseStatusException(INTERNAL_SERVER_ERROR, "Could not read menu image", failure);
        }
    }

    /** Removes a previously stored image after its database reference has committed. */
    public void deleteAfterCommit(String imageUrl) {
        String imageName = managedImageName(imageUrl);
        if (imageName == null) return;
        Runnable delete = () -> {
            try {
                Files.deleteIfExists(resolve(imageName));
            } catch (IOException ignored) {
                // An unreferenced image is safe to leave behind if cleanup temporarily fails.
            }
        };
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    delete.run();
                }
            });
        } else {
            delete.run();
        }
    }

    /** Removes a newly stored image if the transaction that references it rolls back. */
    public void deleteAfterRollback(String imageUrl) {
        if (managedImageName(imageUrl) == null) return;
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            delete(imageUrl);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status != STATUS_COMMITTED) delete(imageUrl);
            }
        });
    }

    public void delete(String imageUrl) {
        String imageName = managedImageName(imageUrl);
        if (imageName == null) return;
        try {
            Files.deleteIfExists(resolve(imageName));
        } catch (IOException failure) {
            throw new ResponseStatusException(INTERNAL_SERVER_ERROR, "Could not remove menu image", failure);
        }
    }

    private String managedImageName(String imageUrl) {
        if (imageUrl == null || !imageUrl.startsWith(PUBLIC_PREFIX)) return null;
        String imageName = imageUrl.substring(PUBLIC_PREFIX.length());
        return imageName.matches(IMAGE_NAME_PATTERN) ? imageName : null;
    }

    private Path resolve(String imageName) {
        Path resolved = directory.resolve(imageName).normalize();
        if (!resolved.getParent().equals(directory)) {
            throw new ResponseStatusException(BAD_REQUEST, "Invalid menu image name");
        }
        return resolved;
    }

    private static ImageFormat detectFormat(byte[] bytes) throws IOException {
        try {
            try (ImageInputStream input = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
                if (input == null) throw new ResponseStatusException(BAD_REQUEST, "The uploaded file is not a supported image");
                Iterator<ImageReader> readers = ImageIO.getImageReaders(input);
                if (!readers.hasNext()) {
                    throw new ResponseStatusException(BAD_REQUEST, "Use a JPEG, PNG, or GIF image");
                }
                ImageReader reader = readers.next();
                try {
                    reader.setInput(input, true, true);
                    ImageFormat format = ImageFormat.fromName(reader.getFormatName());
                    int width = reader.getWidth(0);
                    int height = reader.getHeight(0);
                    if (width <= 0 || height <= 0 || width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION
                            || (long) width * height > MAX_IMAGE_PIXELS) {
                        throw new ResponseStatusException(BAD_REQUEST, "Image dimensions are too large");
                    }
                    return format;
                } finally {
                    reader.dispose();
                }
            }
        } catch (ResponseStatusException invalid) {
            throw invalid;
        } catch (IOException invalid) {
            throw new ResponseStatusException(BAD_REQUEST, "The uploaded file is not a valid image", invalid);
        }
    }

    public record StoredImage(String imageUrl, MediaType mediaType) { }
    public record ImageContent(byte[] bytes, MediaType mediaType) { }

    private enum ImageFormat {
        JPEG("jpg", MediaType.IMAGE_JPEG), PNG("png", MediaType.IMAGE_PNG), GIF("gif", MediaType.IMAGE_GIF);

        private final String extension;
        private final MediaType mediaType;

        ImageFormat(String extension, MediaType mediaType) {
            this.extension = extension;
            this.mediaType = mediaType;
        }

        String extension() { return extension; }
        MediaType mediaType() { return mediaType; }

        static ImageFormat fromName(String name) {
            return switch (name.toUpperCase(Locale.ROOT)) {
                case "JPEG", "JPG" -> JPEG;
                case "PNG" -> PNG;
                case "GIF" -> GIF;
                default -> throw new ResponseStatusException(BAD_REQUEST, "Use a JPEG, PNG, or GIF image");
            };
        }

        static ImageFormat fromExtension(String extension) {
            return switch (extension.toLowerCase(Locale.ROOT)) {
                case "jpg" -> JPEG;
                case "png" -> PNG;
                case "gif" -> GIF;
                default -> throw new ResponseStatusException(NOT_FOUND, "Menu image not found");
            };
        }
    }
}
